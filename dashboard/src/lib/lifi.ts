import {
  BreakEvenPreview,
  McpStreamStatus,
  ReadinessCheck,
  RoutePreview,
  ZapPreview,
} from "@/types/agent";
import { getServerEnv, getServerNumberEnv } from "@/lib/serverEnv";
import { encodeFunctionData, parseAbi } from "viem";

export interface QuoteRequestParams {
  fromChainId: number;
  toChainId: number;
  fromTokenAddress: string;
  toTokenAddress: string;
  fromAmount: string;
  fromAddress: string;
  toAddress: string;
  fromSymbol: string;
  toSymbol: string;
  fromChainName: string;
  toChainName: string;
  slippageBps: number;
}

interface JsonRpcResponse {
  result?: unknown;
  error?: { message?: string };
}

interface LifiChainItem {
  id: number;
  key?: string;
  name?: string;
}

interface TokenBalanceResult {
  balance: string;
  decimals: number;
  tokenSymbol: string;
}

interface AllowanceResult {
  allowance: string;
}

interface GasSuggestionResult {
  amount: string | null;
  amountUsd: number | null;
  decimals: number;
  tokenSymbol: string;
}

interface ExecutionDataRequestParams extends QuoteRequestParams {
  amountUsd: number;
  sourceRealYieldApy: number;
  targetRealYieldApy: number;
  targetProtocol?: string;
}

type ZapTemplate = "yearn-v3" | "aave-v3";

interface ZapTemplateConfig {
  template: ZapTemplate;
  contractAddress: string;
  receiverAddress: string;
  targetTokenAddress: string;
  gasLimit: string;
  calldata: string;
}

export interface ExecutionPreviewData {
  selectedRoute: RoutePreview | null;
  routes: RoutePreview[];
  breakEven: BreakEvenPreview | null;
  readiness: ReadinessCheck | null;
  zapPreview: ZapPreview | null;
}

const MCP_URL = getServerEnv("LIFI_MCP_URL", "https://mcp.li.quest/mcp");
const LIFI_API_URL = getServerEnv("LIFI_API_URL", "https://li.quest/v1");
const API_KEY = getServerEnv("LIFI_API_KEY");

function getHeaders(extra?: Record<string, string>): HeadersInit {
  return {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
    ...(API_KEY ? { "X-LiFi-Api-Key": API_KEY, Authorization: `Bearer ${API_KEY}` } : {}),
    ...extra,
  };
}

async function callMcpTool(toolName: string, args: Record<string, unknown>): Promise<unknown> {
  const initializeRes = await fetch(MCP_URL, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "omniyield-dashboard", version: "1.0.0" },
      },
    }),
    cache: "no-store",
  });

  if (!initializeRes.ok) {
    throw new Error(`MCP initialize failed: ${initializeRes.status}`);
  }

  const sessionId = initializeRes.headers.get("mcp-session-id")?.trim() ?? "";
  const initPayload = (await initializeRes.json()) as JsonRpcResponse;
  if (initPayload.error?.message) {
    throw new Error(initPayload.error.message);
  }

  if (sessionId) {
    await fetch(MCP_URL, {
      method: "POST",
      headers: getHeaders({ "Mcp-Session-Id": sessionId }),
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      cache: "no-store",
    });
  }

  const toolRes = await fetch(MCP_URL, {
    method: "POST",
    headers: getHeaders(sessionId ? { "Mcp-Session-Id": sessionId } : undefined),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: toolName, arguments: args },
    }),
    cache: "no-store",
  });

  if (!toolRes.ok) {
    throw new Error(`MCP ${toolName} failed: ${toolRes.status}`);
  }

  const payload = (await toolRes.json()) as JsonRpcResponse;
  if (payload.error?.message) {
    throw new Error(payload.error.message);
  }

  return payload.result;
}

function extractQuote(result: unknown): any {
  const obj = result as any;
  if (obj?.estimate) return obj;
  if (obj?.quote?.estimate) return obj.quote;
  if (Array.isArray(obj?.content)) {
    const text = obj.content.find((item: any) => typeof item?.text === "string")?.text;
    if (text) {
      try {
        const parsed = JSON.parse(text);
        if (parsed?.estimate) return parsed;
        if (parsed?.quote?.estimate) return parsed.quote;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function extractChains(result: unknown): LifiChainItem[] {
  const obj = result as any;
  if (Array.isArray(obj)) {
    return obj.map((item: any) => ({
      id: Number(item.id),
      key: item.key,
      name: item.name,
    }));
  }
  if (Array.isArray(obj?.chains)) {
    return extractChains(obj.chains);
  }
  if (Array.isArray(obj?.content)) {
    const text = obj.content.find((item: any) => typeof item?.text === "string")?.text;
    if (text) {
      try {
        return extractChains(JSON.parse(text));
      } catch {
        return [];
      }
    }
  }
  return [];
}

function sumUsd(items?: Array<{ amountUSD?: string }>): number {
  return (items ?? []).reduce((total, item) => {
    const value = Number(item.amountUSD ?? 0);
    return total + (Number.isFinite(value) ? value : 0);
  }, 0);
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseJsonFromContent(result: unknown): unknown {
  const obj = result as Record<string, unknown> | null;
  const content = Array.isArray(obj?.content) ? obj.content : null;
  const text = content?.find(
    (item): item is { text: string } => isRecord(item) && typeof item.text === "string"
  )?.text;

  if (!text) {
    return result;
  }

  try {
    return JSON.parse(text);
  } catch {
    return result;
  }
}

function formatTokenAmount(rawAmount: string, decimals: number, precision = 4): string {
  const sanitized = rawAmount.trim();
  if (!/^\d+$/.test(sanitized)) {
    return rawAmount;
  }

  if (decimals <= 0) {
    return sanitized;
  }

  const padded = sanitized.padStart(decimals + 1, "0");
  const integerPart = padded.slice(0, -decimals) || "0";
  const fractionPart = padded.slice(-decimals).replace(/0+$/, "");
  const clippedFraction = fractionPart.slice(0, precision);
  return clippedFraction ? `${integerPart}.${clippedFraction}` : integerPart;
}

function normalizeStepList(data: any): any[] {
  if (Array.isArray(data?.steps)) return data.steps;
  if (Array.isArray(data?.includedSteps)) return data.includedSteps;
  return [];
}

function normalizeRoutePreview(data: any, params: QuoteRequestParams, index = 0): RoutePreview {
  const steps = normalizeStepList(data);
  const crossStep =
    steps.find((step: any) => step?.type === "cross") ??
    steps[0] ??
    data;
  const estimate = crossStep?.estimate ?? data?.estimate ?? {};
  const toolDetails = crossStep?.toolDetails ?? data?.toolDetails ?? {};
  const feeUsd =
    sumUsd(estimate?.feeCosts) || steps.reduce((total, step) => total + sumUsd(step?.estimate?.feeCosts), 0);
  const gasUsd =
    sumUsd(estimate?.gasCosts) || steps.reduce((total, step) => total + sumUsd(step?.estimate?.gasCosts), 0);
  const executionSeconds =
    toNumber(estimate?.executionDuration) ||
    toNumber(estimate?.estimatedTransferTimeSeconds) ||
    steps.reduce((total, step) => total + toNumber(step?.estimate?.executionDuration), 0);
  const bridgeName =
    toolDetails?.name ??
    crossStep?.tool ??
    data?.routeName ??
    data?.tool ??
    "Best Route";
  const approvalAddress =
    estimate?.approvalAddress ??
    steps.find((step: any) => step?.estimate?.approvalAddress)?.estimate?.approvalAddress ??
    null;
  const tags = [
    index === 0 ? "Recommended" : "Alternative",
    executionSeconds > 0 && executionSeconds <= 180 ? "Fast" : "Stable",
    feeUsd + gasUsd <= 5 ? "Low Cost" : "Standard Cost",
  ];

  return {
    id: String(data?.id ?? `route-${index}`),
    bridgeName,
    routeName: data?.routeName ?? `${bridgeName} Route`,
    fromChain: params.fromChainName,
    toChain: params.toChainName,
    fromToken: params.fromSymbol,
    toToken: params.toSymbol,
    fromAmount: String(data?.fromAmount ?? estimate?.fromAmount ?? params.fromAmount),
    toAmountMin: String(data?.toAmountMin ?? estimate?.toAmountMin ?? estimate?.toAmount ?? "0"),
    gasUsd,
    feeUsd,
    totalCostUsd: feeUsd + gasUsd,
    effectiveCostUsd: feeUsd + gasUsd,
    timePenaltyUsd: 0,
    estimatedMinutes: executionSeconds > 0 ? Math.max(1, Math.round(executionSeconds / 60)) : null,
    breakEvenDays: null,
    netAfter7DaysUsd: null,
    netAfter30DaysUsd: null,
    rankingScore: 0,
    rankingReason: "Waiting for yield-based scoring.",
    approvalAddress,
    stepCount: steps.length || 1,
    tags,
    transactionReady: Boolean(data?.transactionRequest ?? steps.some((step) => Boolean(step?.transactionRequest))),
  };
}

function inferZapTemplate(protocolName: string | undefined): ZapTemplate | null {
  const normalized = protocolName?.toLowerCase() ?? "";
  if (normalized.includes("yearn")) return "yearn-v3";
  if (normalized.includes("aave")) return "aave-v3";
  return null;
}

function isHexString(value: string | null | undefined): value is string {
  return typeof value === "string" && /^0x[0-9a-fA-F]+$/.test(value);
}

function buildZapTemplateConfig(params: {
  protocolHint?: string;
  toTokenAddress: string;
  toAddress: string;
  targetAmount: string;
}): ZapTemplateConfig | null {
  const template =
    (getServerEnv("TARGET_ZAP_TEMPLATE").toLowerCase() === "aave-v3"
      ? "aave-v3"
      : getServerEnv("TARGET_ZAP_TEMPLATE").toLowerCase() === "yearn-v3"
        ? "yearn-v3"
        : null) ?? inferZapTemplate(params.protocolHint);
  const contractAddress = getServerEnv("TARGET_ZAP_CONTRACT");
  const receiverAddress = getServerEnv("TARGET_ZAP_RECEIVER", params.toAddress);
  const targetTokenAddress = getServerEnv("TARGET_ZAP_ASSET", params.toTokenAddress);
  const gasLimit = getServerEnv("TARGET_ZAP_GAS_LIMIT", "320000");

  if (!template || !contractAddress || !isHexString(contractAddress) || !isHexString(receiverAddress) || !isHexString(targetTokenAddress)) {
    return null;
  }

  if (template === "yearn-v3") {
    return {
      template,
      contractAddress,
      receiverAddress,
      targetTokenAddress,
      gasLimit,
      calldata: encodeFunctionData({
        abi: parseAbi(["function deposit(uint256 assets, address receiver) returns (uint256 shares)"]),
        functionName: "deposit",
        args: [BigInt(params.targetAmount), receiverAddress as `0x${string}`],
      }),
    };
  }

  const referralCodeRaw = getServerNumberEnv("TARGET_ZAP_AAVE_REFERRAL_CODE", 0);
  const referralCode = Number.isFinite(referralCodeRaw) && referralCodeRaw >= 0 ? referralCodeRaw : 0;
  return {
    template,
    contractAddress,
    receiverAddress,
    targetTokenAddress,
    gasLimit,
    calldata: encodeFunctionData({
      abi: parseAbi(["function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)"]),
      functionName: "supply",
      args: [
        targetTokenAddress as `0x${string}`,
        BigInt(params.targetAmount),
        receiverAddress as `0x${string}`,
        referralCode,
      ],
    }),
  };
}

function enrichRoutesWithYieldMetrics(
  routes: RoutePreview[],
  params: {
    amountUsd: number;
    sourceRealYieldApy: number;
    targetRealYieldApy: number;
    mode: "speed" | "cost";
  }
): RoutePreview[] {
  const deltaApy = params.targetRealYieldApy - params.sourceRealYieldApy;
  const dailyGrossYieldUsd = (params.amountUsd * deltaApy) / 100 / 365;

  return routes.map((route) => {
    const minutes = route.estimatedMinutes ?? 0;
    const timePenaltyUsd = dailyGrossYieldUsd > 0 ? (dailyGrossYieldUsd * minutes) / 1440 : 0;
    const effectiveCostUsd = route.totalCostUsd + timePenaltyUsd;
    const breakEvenDays = dailyGrossYieldUsd > 0 ? effectiveCostUsd / dailyGrossYieldUsd : null;
    const netAfter7DaysUsd = dailyGrossYieldUsd > 0 ? dailyGrossYieldUsd * 7 - effectiveCostUsd : null;
    const netAfter30DaysUsd = dailyGrossYieldUsd > 0 ? dailyGrossYieldUsd * 30 - effectiveCostUsd : null;
    const rankingScore =
      params.mode === "speed"
        ? (netAfter7DaysUsd ?? Number.NEGATIVE_INFINITY) - minutes * 0.08
        : netAfter30DaysUsd ?? Number.NEGATIVE_INFINITY;
    const rankingReason =
      params.mode === "speed"
        ? `In short-horizon mode, ${route.bridgeName} is expected to arrive in ${minutes || "--"} minutes, with a 7-day net return of ${netAfter7DaysUsd != null ? `$${netAfter7DaysUsd.toFixed(2)}` : "no positive net return yet"}.`
        : `In cost-amortization mode, ${route.bridgeName} has a 30-day net return of ${netAfter30DaysUsd != null ? `$${netAfter30DaysUsd.toFixed(2)}` : "no positive net return yet"}, with total friction of $${effectiveCostUsd.toFixed(2)}.`;

    return {
      ...route,
      effectiveCostUsd,
      timePenaltyUsd,
      breakEvenDays,
      netAfter7DaysUsd,
      netAfter30DaysUsd,
      rankingScore,
      rankingReason,
    };
  });
}

async function fetchQuoteViaRest(params: QuoteRequestParams): Promise<RoutePreview> {
  const url = new URL(`${LIFI_API_URL.replace(/\/$/, "")}/quote`);
  url.searchParams.set("fromChain", String(params.fromChainId));
  url.searchParams.set("toChain", String(params.toChainId));
  url.searchParams.set("fromToken", params.fromTokenAddress);
  url.searchParams.set("toToken", params.toTokenAddress);
  url.searchParams.set("fromAmount", params.fromAmount);
  url.searchParams.set("fromAddress", params.fromAddress);
  url.searchParams.set("toAddress", params.toAddress);
  url.searchParams.set("slippage", String(params.slippageBps / 100));

  const res = await fetch(url, {
    headers: getHeaders({ Accept: "application/json" }),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`LI.FI REST quote failed: ${res.status}`);
  }

  const json = await res.json();
  return normalizeRoutePreview(json, params);
}

async function fetchRoutesViaRest(params: QuoteRequestParams): Promise<RoutePreview[]> {
  const res = await fetch(`${LIFI_API_URL.replace(/\/$/, "")}/advanced/routes`, {
    method: "POST",
    headers: getHeaders({ Accept: "application/json" }),
    body: JSON.stringify({
      fromChainId: params.fromChainId,
      toChainId: params.toChainId,
      fromTokenAddress: params.fromTokenAddress,
      toTokenAddress: params.toTokenAddress,
      fromAmount: params.fromAmount,
      fromAddress: params.fromAddress,
      toAddress: params.toAddress,
      options: {
        slippage: params.slippageBps / 100,
        order: getServerEnv("TARGET_POOL_MODE") === "costAveraging" ? "CHEAPEST" : "FASTEST",
      },
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`LI.FI REST routes failed: ${res.status}`);
  }

  const json = (await res.json()) as { routes?: unknown[] };
  return Array.isArray(json.routes)
    ? json.routes.map((route, index) => normalizeRoutePreview(route, params, index))
    : [];
}

function extractRoutes(result: unknown, params: QuoteRequestParams): RoutePreview[] {
  const parsed = parseJsonFromContent(result) as any;
  const routes = Array.isArray(parsed?.routes)
    ? parsed.routes
    : Array.isArray(parsed)
      ? parsed
      : [];
  return routes.map((route: any, index: number) => normalizeRoutePreview(route, params, index));
}

function extractBalance(result: unknown): TokenBalanceResult | null {
  const parsed = parseJsonFromContent(result) as any;
  if (typeof parsed?.balance !== "string") {
    return null;
  }
  return {
    balance: parsed.balance,
    decimals: Number(parsed.decimals ?? 18),
    tokenSymbol: String(parsed.tokenSymbol ?? parsed.symbol ?? "TOKEN"),
  };
}

function extractAllowance(result: unknown): AllowanceResult | null {
  const parsed = parseJsonFromContent(result) as any;
  const allowance = parsed?.allowance ?? parsed?.value;
  return typeof allowance === "string" ? { allowance } : null;
}

function extractGasSuggestion(result: unknown): GasSuggestionResult {
  const parsed = parseJsonFromContent(result) as any;
  const amount =
    typeof parsed?.amount === "string"
      ? parsed.amount
      : typeof parsed?.recommended?.amount === "string"
        ? parsed.recommended.amount
        : typeof parsed?.suggested?.amount === "string"
          ? parsed.suggested.amount
          : null;
  const amountUsd =
    toNumber(parsed?.amountUSD) ||
    toNumber(parsed?.recommended?.amountUSD) ||
    toNumber(parsed?.suggested?.amountUSD) ||
    toNumber(parsed?.standard?.amountUSD) ||
    null;
  const decimals =
    Number(parsed?.decimals ?? parsed?.token?.decimals ?? parsed?.recommended?.token?.decimals ?? 18);
  const tokenSymbol =
    String(parsed?.tokenSymbol ?? parsed?.token?.symbol ?? parsed?.recommended?.token?.symbol ?? "GAS");

  return {
    amount,
    amountUsd: amountUsd && Number.isFinite(amountUsd) ? amountUsd : null,
    decimals: Number.isFinite(decimals) ? decimals : 18,
    tokenSymbol,
  };
}

function isNativeTokenAddress(tokenAddress: string): boolean {
  return /^0x0{40}$/i.test(tokenAddress);
}

function pickSelectedRoute(routes: RoutePreview[]): RoutePreview | null {
  if (!routes.length) return null;
  return [...routes].sort((left, right) => right.rankingScore - left.rankingScore)[0];
}

function buildBreakEvenPreview(params: {
  amountUsd: number;
  sourceRealYieldApy: number;
  targetRealYieldApy: number;
  estimatedCostsUsd: number;
}): BreakEvenPreview {
  const deltaApy = params.targetRealYieldApy - params.sourceRealYieldApy;
  const annualizedNetYieldUsd = (params.amountUsd * deltaApy) / 100;
  const dailyNetYieldUsd = annualizedNetYieldUsd / 365;
  const breakEvenDays = dailyNetYieldUsd > 0 ? params.estimatedCostsUsd / dailyNetYieldUsd : null;

  return {
    amountUsd: params.amountUsd,
    sourceRealYieldApy: params.sourceRealYieldApy,
    targetRealYieldApy: params.targetRealYieldApy,
    deltaApy,
    annualizedNetYieldUsd,
    dailyNetYieldUsd,
    estimatedCostsUsd: params.estimatedCostsUsd,
    breakEvenDays,
    netAfter7DaysUsd: dailyNetYieldUsd * 7 - params.estimatedCostsUsd,
    netAfter30DaysUsd: dailyNetYieldUsd * 30 - params.estimatedCostsUsd,
  };
}

function buildReadinessCheck(params: {
  walletAddress: string;
  sourceTokenSymbol: string;
  nativeTokenSymbol: string;
  requiredSourceAmount: string;
  sourceBalance: TokenBalanceResult | null;
  allowance: AllowanceResult | null;
  gasSuggestion: GasSuggestionResult;
  nativeBalance: TokenBalanceResult | null;
  approvalAddress: string | null;
  sourceTokenAddress: string;
}): ReadinessCheck {
  const sourceBalanceRaw = BigInt(params.sourceBalance?.balance ?? "0");
  const requiredSourceRaw = BigInt(params.requiredSourceAmount);
  const allowanceRaw = BigInt(params.allowance?.allowance ?? "0");
  const nativeBalanceRaw = BigInt(params.nativeBalance?.balance ?? "0");
  const requiredGasRaw = params.gasSuggestion.amount ? BigInt(params.gasSuggestion.amount) : BigInt("0");
  const sourceBalanceReady = sourceBalanceRaw >= requiredSourceRaw;
  const allowanceRequired = !isNativeTokenAddress(params.sourceTokenAddress) && Boolean(params.approvalAddress);
  const allowanceReady = allowanceRequired ? allowanceRaw >= requiredSourceRaw : true;
  const gasReady = requiredGasRaw > BigInt("0") ? nativeBalanceRaw >= requiredGasRaw : nativeBalanceRaw > BigInt("0");
  const messages: string[] = [];

  if (!sourceBalanceReady) {
    messages.push("The source-chain stablecoin balance is insufficient. The position can be monitored, but migration cannot be initiated directly.");
  }
  if (!allowanceReady) {
    messages.push("Allowance is insufficient. Approval must be granted to the LI.FI approvalAddress before execution.");
  }
  if (!gasReady) {
    messages.push("The source-chain native gas balance is insufficient, so the bridge transaction cannot be submitted safely.");
  }
  if (sourceBalanceReady && allowanceReady && gasReady) {
    messages.push("The wallet satisfies source asset, allowance, and gas requirements, so it can move to the signing stage.");
  }

  return {
    walletAddress: params.walletAddress,
    sourceTokenSymbol: params.sourceTokenSymbol,
    nativeTokenSymbol: params.nativeTokenSymbol,
    requiredSourceAmount: formatTokenAmount(params.requiredSourceAmount, params.sourceBalance?.decimals ?? 6),
    sourceBalance: formatTokenAmount(params.sourceBalance?.balance ?? "0", params.sourceBalance?.decimals ?? 6),
    sourceBalanceReady,
    requiredAllowance: allowanceRequired
      ? formatTokenAmount(params.requiredSourceAmount, params.sourceBalance?.decimals ?? 6)
      : null,
    allowance: allowanceRequired
      ? formatTokenAmount(params.allowance?.allowance ?? "0", params.sourceBalance?.decimals ?? 6)
      : null,
    allowanceReady,
    nativeBalance: formatTokenAmount(params.nativeBalance?.balance ?? "0", params.nativeBalance?.decimals ?? 18),
    recommendedGasAmount: params.gasSuggestion.amount
      ? formatTokenAmount(params.gasSuggestion.amount, params.gasSuggestion.decimals)
      : null,
    recommendedGasUsd: params.gasSuggestion.amountUsd,
    gasReady,
    overallReady: sourceBalanceReady && allowanceReady && gasReady,
    messages,
  };
}

function extractZapQuote(result: unknown, params: QuoteRequestParams, meta: {
  mode: ZapPreview["mode"];
  template: ZapPreview["template"];
  targetContractAddress: string | null;
  targetTokenAddress: string | null;
  receiverAddress: string | null;
  targetCallDataPreview: string | null;
  targetGasLimit: string | null;
  fallbackReason: string | null;
}): ZapPreview {
  const parsed = extractQuote(result);
  if (!parsed) {
    return {
      mode: "unavailable",
      template: meta.template,
      transactionReady: false,
      targetContractAddress: meta.targetContractAddress,
      targetTokenAddress: meta.targetTokenAddress,
      receiverAddress: meta.receiverAddress,
      targetCallDataPreview: meta.targetCallDataPreview,
      targetGasLimit: meta.targetGasLimit,
      approvalAddress: null,
      callCount: 0,
      includedStepTools: [],
      toAmountMin: null,
      totalCostUsd: null,
      summary: "Yield Zap preview is not available yet.",
      reason: meta.fallbackReason ?? "The LI.FI MCP response structure could not be parsed.",
    };
  }

  const previewRoute = normalizeRoutePreview(parsed, params);
  const stepTools = normalizeStepList(parsed)
    .map((step: any) => step?.toolDetails?.name ?? step?.tool)
    .filter((item: unknown): item is string => typeof item === "string" && item.length > 0);

  return {
    mode: meta.mode,
    template: meta.template,
    transactionReady: previewRoute.transactionReady,
    targetContractAddress: meta.targetContractAddress,
    targetTokenAddress: meta.targetTokenAddress,
    receiverAddress: meta.receiverAddress,
    targetCallDataPreview: meta.targetCallDataPreview,
    targetGasLimit: meta.targetGasLimit,
    approvalAddress: previewRoute.approvalAddress ?? null,
    callCount: meta.targetContractAddress ? 1 : 0,
    includedStepTools: stepTools,
    toAmountMin: previewRoute.toAmountMin,
    totalCostUsd: previewRoute.totalCostUsd,
    summary:
      meta.mode === "configured"
        ? `A ${meta.template ?? "standard"} yield Zap preview has been generated. The route will bridge first and then call the target protocol contract directly.`
        : "A bridge-only contract-calls preview has been generated. Add the target protocol calldata to upgrade it into a full yield Zap.",
    reason: meta.fallbackReason,
  };
}

function buildFallbackZapPreview(params: {
  selectedRoute: RoutePreview | null;
  mode: ZapPreview["mode"];
  template: ZapPreview["template"];
  targetContractAddress: string | null;
  targetTokenAddress: string | null;
  receiverAddress: string | null;
  targetCallDataPreview: string | null;
  targetGasLimit: string | null;
  reason: string;
}): ZapPreview {
  const route = params.selectedRoute;

  return {
    mode: params.mode,
    template: params.template,
    transactionReady: Boolean(route?.transactionReady),
    targetContractAddress: params.targetContractAddress,
    targetTokenAddress: params.targetTokenAddress,
    receiverAddress: params.receiverAddress,
    targetCallDataPreview: params.targetCallDataPreview,
    targetGasLimit: params.targetGasLimit,
    approvalAddress: route?.approvalAddress ?? null,
    callCount: params.targetContractAddress ? 1 : 0,
    includedStepTools: route?.bridgeName ? [route.bridgeName] : [],
    toAmountMin: route?.toAmountMin ?? null,
    totalCostUsd: route?.totalCostUsd ?? null,
    summary:
      params.mode === "configured"
        ? "Yield Zap contract parameters were resolved. The UI is temporarily showing a bridge-route fallback preview and will automatically restore the full Zap result once contract-calls responds again."
        : "The UI has fallen back to a bridge-only preview. Minimum received amount, cost, and the primary route are still available.",
    reason: params.reason,
  };
}

export async function fetchQuotePreview(params: QuoteRequestParams): Promise<RoutePreview> {
  try {
    const result = await callMcpTool("get-quote", {
      fromChain: params.fromChainId,
      toChain: params.toChainId,
      fromToken: params.fromTokenAddress,
      toToken: params.toTokenAddress,
      fromAmount: params.fromAmount,
      fromAddress: params.fromAddress,
      toAddress: params.toAddress,
      slippage: params.slippageBps / 100,
    });
    const quote = extractQuote(result);
    if (quote) {
      return normalizeRoutePreview(quote, params);
    }
    throw new Error("The MCP quote response structure could not be parsed");
  } catch {
    return fetchQuoteViaRest(params);
  }
}

export async function fetchExecutionPreviewData(
  params: ExecutionDataRequestParams
): Promise<ExecutionPreviewData> {
  const baseRoutes = await (async () => {
    try {
      const result = await callMcpTool("get-routes", {
        fromChainId: params.fromChainId,
        toChainId: params.toChainId,
        fromTokenAddress: params.fromTokenAddress,
        toTokenAddress: params.toTokenAddress,
        fromAddress: params.fromAddress,
        toAddress: params.toAddress,
        fromAmount: params.fromAmount,
      });
      const parsedRoutes = extractRoutes(result, params);
      return parsedRoutes.length > 0 ? parsedRoutes : [await fetchQuotePreview(params)];
    } catch {
      const fallbackRoutes = await fetchRoutesViaRest(params).catch(() => []);
      return fallbackRoutes.length > 0 ? fallbackRoutes : [await fetchQuotePreview(params)];
    }
  })();

  const mode = getServerEnv("TARGET_POOL_MODE") === "costAveraging" ? "cost" : "speed";
  const routes = enrichRoutesWithYieldMetrics(baseRoutes, {
    amountUsd: params.amountUsd,
    sourceRealYieldApy: params.sourceRealYieldApy,
    targetRealYieldApy: params.targetRealYieldApy,
    mode,
  });

  const selectedRoute = pickSelectedRoute(routes);
  const [sourceBalance, nativeBalance, gasSuggestion, allowanceResult, zapPreview] = await Promise.all([
    callMcpTool("get-token-balance", {
      chain: params.fromChainId,
      tokenAddress: params.fromTokenAddress,
      walletAddress: params.fromAddress,
    }).then(extractBalance).catch(() => null),
    callMcpTool("get-native-token-balance", {
      chain: params.fromChainId,
      address: params.fromAddress,
    }).then(extractBalance).catch(() => null),
    callMcpTool("get-gas-suggestion", {
      chainId: params.fromChainId,
    }).then(extractGasSuggestion).catch(() => ({ amount: null, amountUsd: null, decimals: 18, tokenSymbol: "GAS" })),
    selectedRoute?.approvalAddress
      ? callMcpTool("get-allowance", {
          chain: params.fromChainId,
          tokenAddress: params.fromTokenAddress,
          ownerAddress: params.fromAddress,
          spenderAddress: selectedRoute.approvalAddress,
        }).then(extractAllowance).catch(() => null)
      : Promise.resolve(null),
    (async () => {
      const zapTemplate = buildZapTemplateConfig({
        protocolHint: getServerEnv("TARGET_ZAP_PROTOCOL", params.targetProtocol ?? ""),
        toTokenAddress: params.toTokenAddress,
        toAddress: params.toAddress,
        targetAmount: selectedRoute?.toAmountMin ?? params.fromAmount,
      });
      const mode: ZapPreview["mode"] = zapTemplate ? "configured" : "bridge-only";
      const fallbackReason = zapTemplate
        ? null
        : "TARGET_ZAP_CONTRACT is missing or the protocol template could not be identified. Falling back to a bridge-only preview. Yearn and Aave templates will generate calldata automatically after configuration is completed.";

      try {
        const result = await callMcpTool("get-quote-with-calls", {
          fromChain: params.fromChainId,
          toChain: params.toChainId,
          fromToken: params.fromTokenAddress,
          toToken: params.toTokenAddress,
          fromAddress: params.fromAddress,
          toAddress: params.toAddress,
          fromAmount: params.fromAmount,
          slippage: params.slippageBps / 100,
          contractCalls: zapTemplate
            ? [
                {
                  fromAmount: selectedRoute?.toAmountMin ?? params.fromAmount,
                  fromTokenAddress: zapTemplate.targetTokenAddress,
                  toContractAddress: zapTemplate.contractAddress,
                  toContractCallData: zapTemplate.calldata,
                  toContractGasLimit: zapTemplate.gasLimit,
                },
              ]
            : [],
        });

        const preview = extractZapQuote(result, params, {
          mode,
          template: zapTemplate?.template ?? null,
          targetContractAddress: zapTemplate?.contractAddress ?? null,
          targetTokenAddress: zapTemplate?.targetTokenAddress ?? null,
          receiverAddress: zapTemplate?.receiverAddress ?? null,
          targetCallDataPreview: zapTemplate?.calldata ?? null,
          targetGasLimit: zapTemplate?.gasLimit ?? null,
          fallbackReason,
        });

        if (preview.mode === "unavailable" && selectedRoute) {
          return buildFallbackZapPreview({
            selectedRoute,
            mode,
            template: zapTemplate?.template ?? null,
            targetContractAddress: zapTemplate?.contractAddress ?? null,
            targetTokenAddress: zapTemplate?.targetTokenAddress ?? null,
            receiverAddress: zapTemplate?.receiverAddress ?? null,
            targetCallDataPreview: zapTemplate?.calldata ?? null,
            targetGasLimit: zapTemplate?.gasLimit ?? null,
            reason: preview.reason ?? fallbackReason ?? "The LI.FI MCP response structure could not be parsed.",
          });
        }

        return preview;
      } catch (error) {
        if (selectedRoute) {
          return buildFallbackZapPreview({
            selectedRoute,
            mode,
            template: zapTemplate?.template ?? null,
            targetContractAddress: zapTemplate?.contractAddress ?? null,
            targetTokenAddress: zapTemplate?.targetTokenAddress ?? null,
            receiverAddress: zapTemplate?.receiverAddress ?? null,
            targetCallDataPreview: zapTemplate?.calldata ?? null,
            targetGasLimit: zapTemplate?.gasLimit ?? null,
            reason: error instanceof Error ? error.message : fallbackReason ?? "Unknown error",
          });
        }

        return {
          mode: "unavailable",
          template: zapTemplate?.template ?? null,
          transactionReady: false,
          targetContractAddress: zapTemplate?.contractAddress ?? null,
          targetTokenAddress: zapTemplate?.targetTokenAddress ?? null,
          receiverAddress: zapTemplate?.receiverAddress ?? null,
          targetCallDataPreview: zapTemplate?.calldata ?? null,
          targetGasLimit: zapTemplate?.gasLimit ?? null,
          approvalAddress: null,
          callCount: 0,
          includedStepTools: [],
          toAmountMin: null,
          totalCostUsd: null,
          summary: "Failed to fetch the yield Zap preview.",
          reason: error instanceof Error ? error.message : "Unknown error",
        } satisfies ZapPreview;
      }
    })(),
  ]);

  const estimatedCostsUsd = selectedRoute?.totalCostUsd ?? 0;
  const breakEven = buildBreakEvenPreview({
    amountUsd: params.amountUsd,
    sourceRealYieldApy: params.sourceRealYieldApy,
    targetRealYieldApy: params.targetRealYieldApy,
    estimatedCostsUsd: Math.max(estimatedCostsUsd, zapPreview?.totalCostUsd ?? 0),
  });

  const readiness = buildReadinessCheck({
    walletAddress: params.fromAddress,
    sourceTokenSymbol: params.fromSymbol,
    nativeTokenSymbol: nativeBalance?.tokenSymbol ?? gasSuggestion.tokenSymbol,
    requiredSourceAmount: params.fromAmount,
    sourceBalance,
    allowance: allowanceResult,
    gasSuggestion,
    nativeBalance,
    approvalAddress: selectedRoute?.approvalAddress ?? zapPreview?.approvalAddress ?? null,
    sourceTokenAddress: params.fromTokenAddress,
  });

  return {
    selectedRoute,
    routes,
    breakEven,
    readiness,
    zapPreview,
  };
}

export async function fetchMcpStreamStatus(): Promise<McpStreamStatus> {
  try {
    const result = await callMcpTool("get-chains", {});
    const chains = extractChains(result).filter((chain) => Number.isFinite(chain.id));
    if (chains.length > 0) {
      return {
        mode: "connected",
        detail: `Streaming monitor active. Synced ${chains.length} LI.FI-supported chains.`,
        supportedChainCount: chains.length,
        chainPreview: chains.slice(0, 4).map((chain) => chain.name ?? String(chain.id)),
      };
    }
    return {
      mode: "fallback",
      detail: "get-chains returned an empty result. Falling back to local display.",
      supportedChainCount: 0,
      chainPreview: [],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown MCP error";
    return {
      mode: "fallback",
      detail: message,
      supportedChainCount: 0,
      chainPreview: [],
    };
  }
}
