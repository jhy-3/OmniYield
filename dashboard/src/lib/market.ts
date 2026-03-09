import {
  AgentStatusItem,
  InvestmentRecommendation,
  MarketAnalysis,
  McpStreamStatus,
  MonitorSnapshot,
  MonitoredPool,
  TerminalLogItem,
} from "@/types/agent";
import { fetchMcpStreamStatus } from "@/lib/lifi";
import { formatCompactUsd } from "@/lib/format";
import { generateStrategyAnalysis } from "@/lib/strategyNarrator";

interface YieldPoolApiItem {
  pool: string;
  chain: string;
  project: string;
  symbol: string;
  tvlUsd?: number;
  apy?: number;
  apyBase?: number;
  apyReward?: number;
}

interface SupportedChain {
  chainId: number;
  name: string;
}

const SUPPORTED_CHAINS: SupportedChain[] = [
  { chainId: 1, name: "Ethereum" },
  { chainId: 137, name: "Polygon" },
  { chainId: 42161, name: "Arbitrum" },
  { chainId: 10, name: "Optimism" },
  { chainId: 56, name: "BSC" },
  { chainId: 43114, name: "Avalanche" },
  { chainId: 8453, name: "Base" },
];

const CHAIN_ID_BY_NAME = new Map(
  SUPPORTED_CHAINS.map((chain) => [chain.name.toLowerCase(), chain.chainId])
);

const TOKEN_REGISTRY: Record<string, Partial<Record<number, string>>> = {
  USDC: {
    1: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    10: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
    137: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
    42161: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    43114: "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E",
    8453: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  },
  USDT: {
    1: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    10: "0x94b008aA00579c1307B0EF2c499ad98a8ce58e58",
    137: "0xc2132D05D31c914a87C6611C10748AaCbD31c914",
    42161: "0xFd086bC7CD5C481DCC9C85ebe478A1C0b69FCbb9",
    8453: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
  },
  DAI: {
    1: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
    10: "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1",
    137: "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063",
    42161: "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1",
    8453: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb",
  },
};

const SUPPORTED_STABLE_SYMBOLS = ["USDC", "USDT", "DAI"] as const;
const EXECUTABLE_SYMBOLS = new Set<string>(SUPPORTED_STABLE_SYMBOLS);
const SUPPORTED_STABLE_SYMBOL_SET = new Set<string>(SUPPORTED_STABLE_SYMBOLS);
const MIN_TVL_USD = Number(process.env.MONITOR_MIN_TVL_USD ?? 500_000);
const MIN_BASELINE_TVL_USD = Number(process.env.MONITOR_MIN_BASELINE_TVL_USD ?? 10_000_000);
const RELAXED_BASELINE_TVL_USD = Number(process.env.MONITOR_RELAXED_BASELINE_TVL_USD ?? 2_000_000);
const MAX_SPOTLIGHT_POOLS = Number(process.env.MONITOR_SPOTLIGHT_POOL_COUNT ?? 96);
const ANALYSIS_INTERVAL_MS = Number(process.env.MONITOR_ANALYSIS_INTERVAL_MS ?? 60_000);
const TERMINAL_LOG_LIMIT = Number(process.env.MONITOR_TERMINAL_LOG_LIMIT ?? 60);
const MIN_ACTIONABLE_YIELD_EDGE_APY = Number(process.env.MONITOR_MIN_ACTIONABLE_YIELD_EDGE_APY ?? 0.35);
const MAX_ACTIONABLE_REWARD_SHARE = Number(process.env.MONITOR_MAX_ACTIONABLE_REWARD_SHARE ?? 0.7);
const MAX_BASELINE_REWARD_SHARE = Number(process.env.MONITOR_MAX_BASELINE_REWARD_SHARE ?? 0.35);
const MAX_BASELINE_REAL_YIELD_APY = Number(process.env.MONITOR_MAX_BASELINE_REAL_YIELD_APY ?? 25);
const BASELINE_REAL_YIELD_SOFT_CAP_APY = Number(process.env.MONITOR_BASELINE_REAL_YIELD_SOFT_CAP_APY ?? 15);
const BASELINE_PROTOCOL_ALLOWLIST = new Set(
  (process.env.MONITOR_BASELINE_PROTOCOL_ALLOWLIST ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
);
const DEFILLAMA_POOL_BASE_URL = "https://defillama.com/yields/pool";

let analysisCache: {
  fingerprint: string;
  expiresAt: number;
  analysis: MarketAnalysis;
} | null = null;
let terminalLogHistory: TerminalLogItem[] = [];

function nowTime(): string {
  return new Date().toTimeString().slice(0, 8);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function toNumber(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

function stripSymbolAnnotations(symbol: string): string {
  return symbol.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeRequestedSymbol(symbol: string): string {
  return stripSymbolAnnotations(symbol).toUpperCase();
}

function normalizeExactStableSymbol(symbol: string): string | null {
  const normalized = normalizeRequestedSymbol(symbol);
  return SUPPORTED_STABLE_SYMBOL_SET.has(normalized) ? normalized : null;
}

function deriveRealYield(pool: YieldPoolApiItem): {
  nominalApy: number;
  baseApy: number;
  rewardApy: number;
  realYieldApy: number;
  rewardShare: number;
} {
  const nominalApy = clamp(toNumber(pool.apy), -100, 300);
  const baseApy = clamp(toNumber(pool.apyBase), -100, 300);
  const rewardApy = clamp(toNumber(pool.apyReward), 0, 300);
  const realYieldApy = clamp(
    baseApy > 0 ? baseApy : nominalApy - rewardApy,
    -100,
    300
  );
  const rewardShare = nominalApy > 0 ? clamp(rewardApy / nominalApy, 0, 1) : 0;

  return {
    nominalApy,
    baseApy,
    rewardApy,
    realYieldApy,
    rewardShare,
  };
}

function deriveHealth(tvlUsd: number, rewardShare: number): MonitoredPool["health"] {
  if (tvlUsd >= 10_000_000 && rewardShare <= 0.35) return "Stable";
  if (tvlUsd >= 2_000_000 && rewardShare <= 0.6) return "Watch";
  return "High Volatility";
}

function buildPoolUrl(poolId: string): string {
  return `${DEFILLAMA_POOL_BASE_URL}/${encodeURIComponent(poolId)}`;
}

function buildPool(item: YieldPoolApiItem): MonitoredPool | null {
  const chainId = CHAIN_ID_BY_NAME.get(item.chain.toLowerCase());
  const normalizedSymbol = normalizeExactStableSymbol(item.symbol);
  const tvlUsd = toNumber(item.tvlUsd);

  if (!chainId || !normalizedSymbol || tvlUsd < MIN_TVL_USD) {
    return null;
  }

  const yields = deriveRealYield(item);
  const tokenAddress = TOKEN_REGISTRY[normalizedSymbol]?.[chainId];

  return {
    id: item.pool,
    pool: item.pool,
    protocol: item.project,
    chain: item.chain,
    chainId,
    symbol: item.symbol,
    normalizedSymbol,
    tokenAddress,
    poolUrl: buildPoolUrl(item.pool),
    tvlUsd,
    nominalApy: yields.nominalApy,
    baseApy: yields.baseApy,
    rewardApy: yields.rewardApy,
    realYieldApy: yields.realYieldApy,
    rewardShare: yields.rewardShare,
    health: deriveHealth(tvlUsd, yields.rewardShare),
    actionability:
      tokenAddress && EXECUTABLE_SYMBOLS.has(normalizedSymbol) ? "Actionable" : "Monitor Only",
  };
}

function rankStableAnchor(pool: MonitoredPool): number {
  const cappedRealYield = Math.min(pool.realYieldApy, BASELINE_REAL_YIELD_SOFT_CAP_APY);
  const healthBonus = pool.health === "Stable" ? 4 : 1.5;
  return Math.log10(Math.max(pool.tvlUsd, 1)) * 4 + cappedRealYield * 1.2 + healthBonus - pool.rewardShare * 14;
}

function rankOpportunity(sourcePool: MonitoredPool, targetPool: MonitoredPool): number {
  return (
    (targetPool.realYieldApy - sourcePool.realYieldApy) * 4 +
    Math.log10(Math.max(targetPool.tvlUsd, 1)) * 2 -
    targetPool.rewardShare * 10
  );
}

function isStrictBaselinePool(pool: MonitoredPool): boolean {
  if (pool.actionability !== "Actionable") return false;
  if (!SUPPORTED_STABLE_SYMBOL_SET.has(pool.normalizedSymbol)) return false;
  if (pool.tvlUsd < MIN_BASELINE_TVL_USD) return false;
  if (pool.health === "High Volatility") return false;
  if (pool.rewardShare > MAX_BASELINE_REWARD_SHARE) return false;
  if (pool.realYieldApy > MAX_BASELINE_REAL_YIELD_APY) return false;
  if (
    BASELINE_PROTOCOL_ALLOWLIST.size > 0 &&
    !BASELINE_PROTOCOL_ALLOWLIST.has(pool.protocol.toLowerCase())
  ) {
    return false;
  }
  return true;
}

function isFallbackBaselinePool(pool: MonitoredPool): boolean {
  return (
    pool.actionability === "Actionable" &&
    SUPPORTED_STABLE_SYMBOL_SET.has(pool.normalizedSymbol) &&
    pool.tvlUsd >= RELAXED_BASELINE_TVL_USD &&
    pool.health !== "High Volatility" &&
    pool.rewardShare <= Math.max(MAX_BASELINE_REWARD_SHARE, 0.5) &&
    pool.realYieldApy <= Math.max(MAX_BASELINE_REAL_YIELD_APY, BASELINE_REAL_YIELD_SOFT_CAP_APY + 10)
  );
}

function isActionableTargetPool(sourcePool: MonitoredPool, targetPool: MonitoredPool): boolean {
  return (
    targetPool.id !== sourcePool.id &&
    targetPool.chainId !== sourcePool.chainId &&
    targetPool.normalizedSymbol === sourcePool.normalizedSymbol &&
    targetPool.actionability === "Actionable" &&
    targetPool.realYieldApy > sourcePool.realYieldApy + MIN_ACTIONABLE_YIELD_EDGE_APY &&
    targetPool.rewardShare <= MAX_ACTIONABLE_REWARD_SHARE &&
    targetPool.health !== "High Volatility"
  );
}

function selectBaselinePool(pools: MonitoredPool[]): MonitoredPool | null {
  const strictBaseline = [...pools]
    .filter(isStrictBaselinePool)
    .sort((a, b) => rankStableAnchor(b) - rankStableAnchor(a))[0];

  if (strictBaseline) {
    return strictBaseline;
  }

  const relaxedBaseline = [...pools]
    .filter(isFallbackBaselinePool)
    .sort((a, b) => rankStableAnchor(b) - rankStableAnchor(a))[0];

  if (relaxedBaseline) {
    return relaxedBaseline;
  }

  return (
    [...pools]
      .filter(
        (pool) =>
            pool.actionability === "Actionable" &&
          SUPPORTED_STABLE_SYMBOL_SET.has(pool.normalizedSymbol)
      )
      .sort((a, b) => rankStableAnchor(b) - rankStableAnchor(a))[0] ?? null
  );
}

function formatPercent(value: number): string {
  return `${value.toFixed(2)}%`;
}

function formatRewardShare(value: number): string {
  return `${(value * 100).toFixed(0)}%`;
}

function formatLabeledSection(label: string, content: string): string {
  return `${label}: ${content}`;
}

function createLog(
  role: string,
  title: string,
  summary: string,
  color: string,
  suffix: string,
  options?: {
    details?: string[];
    metrics?: TerminalLogItem["metrics"];
    status?: TerminalLogItem["status"];
  }
): TerminalLogItem {
  return {
    id: `${Date.now()}-${suffix}`,
    role,
    title,
    summary,
    details: options?.details ?? [],
    metrics: options?.metrics,
    status: options?.status ?? "info",
    color,
    ts: nowTime(),
  };
}

function describeNoTransferReason(
  currentPool: MonitoredPool,
  bestCandidate: MonitoredPool | null,
  mcpStatus: McpStreamStatus
): { summary: string; rationale: string[] } {
  if (!bestCandidate) {
    return {
      summary: `No actionable cross-chain candidate was found for ${currentPool.normalizedSymbol}.`,
      rationale: [
        formatLabeledSection(
          "Yield Edge",
          `The baseline pool real yield is ${formatPercent(currentPool.realYieldApy)}, but there is no actionable same-asset target on another chain, so no valid yield-edge comparison can be established.`
        ),
        formatLabeledSection(
          "Cost",
          "LI.FI quoting has not been triggered yet. Initiating a cross-chain move now would only add gas and bridge costs without a clear yield offset."
        ),
        formatLabeledSection(
          "Reward Dependency",
          `The baseline pool reward share is ${formatRewardShare(currentPool.rewardShare)}, and there is no alternative with lower incentive dependency and higher real yield.`
        ),
        formatLabeledSection("MCP Availability", `Current MCP status: ${mcpStatus.mode}. ${mcpStatus.detail}`),
      ],
    };
  }

  const yieldDelta = bestCandidate.realYieldApy - currentPool.realYieldApy;

  return {
    summary: `Do not migrate yet. Keep monitoring ${bestCandidate.chain} ${bestCandidate.protocol} ${bestCandidate.symbol}.`,
    rationale: [
      formatLabeledSection(
        "Yield Edge",
        yieldDelta <= MIN_ACTIONABLE_YIELD_EDGE_APY
          ? `The target pool real yield is ${formatPercent(bestCandidate.realYieldApy)}, only ${formatPercent(yieldDelta)} above the baseline ${formatPercent(currentPool.realYieldApy)}, below the execution threshold of ${formatPercent(MIN_ACTIONABLE_YIELD_EDGE_APY)}.`
          : `The target pool real yield is ${formatPercent(bestCandidate.realYieldApy)}, but the position still does not clear the combined risk checks.`
      ),
      formatLabeledSection(
        "Cost",
        `Before a sufficient yield edge is confirmed, it is not worth paying extra gas, bridge fees, and slippage for a ${currentPool.chain} -> ${bestCandidate.chain} migration.`
      ),
      formatLabeledSection(
        "Reward Dependency",
        bestCandidate.rewardShare > MAX_ACTIONABLE_REWARD_SHARE
          ? `The target pool reward share is ${formatRewardShare(bestCandidate.rewardShare)}, above the ${formatRewardShare(MAX_ACTIONABLE_REWARD_SHARE)} threshold, which weakens yield durability.`
          : `The target pool reward share is ${formatRewardShare(bestCandidate.rewardShare)} and its health is ${bestCandidate.health}${bestCandidate.health === "High Volatility" ? ", which still indicates elevated volatility" : ""}.`
      ),
      formatLabeledSection("MCP Availability", `Current MCP status: ${mcpStatus.mode}. ${mcpStatus.detail}`),
    ],
  };
}

function appendTerminalLogs(logs: TerminalLogItem[]): TerminalLogItem[] {
  terminalLogHistory = [...terminalLogHistory, ...logs].slice(-TERMINAL_LOG_LIMIT);
  return terminalLogHistory;
}

function buildAnalysisFingerprint(params: {
  currentPool: MonitoredPool | null;
  recommendation: InvestmentRecommendation | null;
  mcpStatus: McpStreamStatus;
  spotlightPools: MonitoredPool[];
}): string {
  return JSON.stringify({
    currentPool: params.currentPool
      ? {
          id: params.currentPool.id,
          realYieldApy: Number(params.currentPool.realYieldApy.toFixed(4)),
          rewardShare: Number(params.currentPool.rewardShare.toFixed(4)),
        }
      : null,
    recommendation: params.recommendation
      ? {
          actionable: params.recommendation.actionable,
          yieldDeltaApy: Number(params.recommendation.yieldDeltaApy.toFixed(4)),
          sourceId: params.recommendation.sourcePool.id,
          targetId: params.recommendation.targetPool?.id ?? null,
        }
      : null,
    mcp: params.mcpStatus.mode,
    spotlight: params.spotlightPools.slice(0, 4).map((pool) => pool.id),
  });
}

async function getPeriodicAnalysis(params: {
  generatedAt: string;
  universeSize: number;
  currentPool: MonitoredPool | null;
  recommendation: InvestmentRecommendation | null;
  mcpStatus: McpStreamStatus;
  spotlightPools: MonitoredPool[];
}): Promise<{ analysis: MarketAnalysis; isFresh: boolean }> {
  const fingerprint = buildAnalysisFingerprint({
    currentPool: params.currentPool,
    recommendation: params.recommendation,
    mcpStatus: params.mcpStatus,
    spotlightPools: params.spotlightPools,
  });
  const now = Date.now();

  if (
    analysisCache &&
    analysisCache.fingerprint === fingerprint &&
    analysisCache.expiresAt > now
  ) {
    return { analysis: analysisCache.analysis, isFresh: false };
  }

  const analysis = await generateStrategyAnalysis({
    generatedAt: params.generatedAt,
    universeSize: params.universeSize,
    currentPool: params.currentPool,
    recommendation: params.recommendation,
    mcpStatus: params.mcpStatus,
    spotlightPools: params.spotlightPools,
  });

  analysisCache = {
    fingerprint,
    expiresAt: now + ANALYSIS_INTERVAL_MS,
    analysis,
  };

  return { analysis, isFresh: true };
}

async function fetchYieldPools(): Promise<YieldPoolApiItem[]> {
  const res = await fetch("https://yields.llama.fi/pools", {
    next: { revalidate: 0 },
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`DeFiLlama request failed: ${res.status}`);
  }

  const json = (await res.json()) as { data?: YieldPoolApiItem[] };
  return Array.isArray(json.data) ? json.data : [];
}

export async function buildMonitorSnapshot(): Promise<MonitorSnapshot> {
  const rawPools = await fetchYieldPools();
  const mcpStatus = await fetchMcpStreamStatus();
  const generatedAt = new Date().toISOString();
  const monitoredPools = rawPools
    .map(buildPool)
    .filter((pool): pool is MonitoredPool => Boolean(pool))
    .sort((a, b) => {
      const scoreA = a.realYieldApy + Math.log10(Math.max(a.tvlUsd, 1)) - a.rewardShare * 5;
      const scoreB = b.realYieldApy + Math.log10(Math.max(b.tvlUsd, 1)) - b.rewardShare * 5;
      return scoreB - scoreA;
    });

  const currentPool = selectBaselinePool(monitoredPools);

  const comparableTargets =
    currentPool == null
      ? []
      : [...monitoredPools]
          .filter(
            (pool) =>
              pool.actionability === "Actionable" &&
              pool.id !== currentPool.id &&
              pool.chainId !== currentPool.chainId &&
              pool.normalizedSymbol === currentPool.normalizedSymbol
          )
          .sort((a, b) => rankOpportunity(currentPool, b) - rankOpportunity(currentPool, a));

  const bestCandidate = comparableTargets[0] ?? null;

  const targetPool =
    currentPool == null
      ? null
      : comparableTargets.find((pool) => isActionableTargetPool(currentPool, pool)) ?? null;

  const noTransferDecision =
    currentPool == null || targetPool
      ? null
      : describeNoTransferReason(currentPool, bestCandidate, mcpStatus);

  const recommendation: InvestmentRecommendation | null =
    currentPool == null
      ? null
      : {
          sourcePool: currentPool,
          targetPool,
          actionable: Boolean(targetPool),
          yieldDeltaApy: targetPool
            ? targetPool.realYieldApy - currentPool.realYieldApy
            : 0,
          summary: targetPool
            ? `Keep monitoring ${monitoredPools.length} live cross-chain pools. A migration is currently available from ${currentPool.chain} ${currentPool.protocol} ${currentPool.symbol} to ${targetPool.chain} ${targetPool.protocol} ${targetPool.symbol}.`
            : noTransferDecision?.summary ?? `No actionable migration currently outperforms the baseline pool. Keep monitoring ${monitoredPools.length} live cross-chain pools.`,
          rationale: targetPool
            ? [
                `Baseline real yield: ${formatPercent(currentPool.realYieldApy)}. Target real yield: ${formatPercent(targetPool.realYieldApy)}. Yield edge: ${formatPercent(
                  targetPool.realYieldApy - currentPool.realYieldApy
                )}.`,
                `Target TVL: ${formatCompactUsd(targetPool.tvlUsd)}. Reward dependency: ${formatRewardShare(targetPool.rewardShare)}. Health: ${targetPool.health}.`,
                "The dashboard only outputs the recommendation by default. LI.FI MCP quoting starts only after the manual trigger is clicked.",
              ]
            : noTransferDecision?.rationale ?? [
                `The baseline pool on ${currentPool.chain} ${currentPool.protocol} has a real yield of ${formatPercent(currentPool.realYieldApy)}.`,
                "Most higher-yield pools currently rely too heavily on rewards or do not have enough liquidity, so a cross-chain move is not recommended yet.",
              ],
        };

  const spotlightPools = monitoredPools.slice(0, Math.max(MAX_SPOTLIGHT_POOLS, 6));
  const chainCount = new Set(monitoredPools.map((pool) => pool.chainId)).size;
  const { analysis, isFresh } = await getPeriodicAnalysis({
    generatedAt,
    universeSize: monitoredPools.length,
    currentPool,
    recommendation,
    mcpStatus,
    spotlightPools,
  });

  const agents: AgentStatusItem[] = [
    {
      id: "data",
      label: "Data Indexer",
      status: "syncing",
      detail: `Cross-chain pool snapshot ${new Date(generatedAt).toLocaleTimeString("en-GB", { hour12: false })}`,
    },
    {
      id: "risk",
      label: "Quant Risk",
      status: recommendation?.actionable ? "monitoring" : "warning",
      detail: recommendation?.actionable ? analysis.strategy : "No strong migration signal yet",
    },
    {
      id: "mcp",
      label: "LI.FI MCP",
      status:
        mcpStatus.mode === "connected"
          ? "monitoring"
          : mcpStatus.mode === "fallback"
            ? "warning"
            : "error",
      detail: mcpStatus.detail,
    },
  ];

  const snapshotLogs: TerminalLogItem[] = [
    createLog(
      "Data Indexer",
      "Monitoring universe refreshed",
      `Synced ${monitoredPools.length} real-yield pools across ${chainCount} chains.`,
      "text-cyan-400",
      "data",
      {
        status: "info",
        metrics: [
          { label: "Pools", value: String(monitoredPools.length) },
          { label: "Chains", value: String(chainCount) },
          { label: "Baseline", value: currentPool ? `${currentPool.chain} ${currentPool.protocol}` : "Pending" },
        ],
        details: currentPool
          ? [
              `Current baseline ${currentPool.symbol} real yield: ${formatPercent(currentPool.realYieldApy)}. TVL: ${formatCompactUsd(currentPool.tvlUsd)}.`,
              "The baseline pool is selected with conservative rules: exact stablecoin match, high TVL, no high-volatility profile, low reward dependency, and outlier APY suppression.",
            ]
          : ["No baseline pool is confirmed yet. Waiting for the next snapshot."],
      }
    ),
    createLog(
      "Quant Risk",
      recommendation?.actionable ? "Strategy verdict: prepare migration" : "Strategy verdict: stay put",
      recommendation?.actionable
        ? `Actionable opportunity detected: ${recommendation.sourcePool.chain} -> ${recommendation.targetPool?.chain}, real yield edge ${formatPercent(recommendation.yieldDeltaApy)}.`
        : noTransferDecision?.summary ?? "Monitoring mode remains active. No immediate cross-chain move is justified.",
      "text-violet-400",
      "risk",
      {
        status: recommendation?.actionable ? "success" : "warning",
        metrics: recommendation?.actionable
          ? [
              { label: "Baseline Real Yield", value: formatPercent(recommendation.sourcePool.realYieldApy) },
              { label: "Target Real Yield", value: formatPercent(recommendation.targetPool?.realYieldApy ?? 0) },
              { label: "Yield Edge", value: formatPercent(recommendation.yieldDeltaApy) },
              { label: "Target TVL", value: formatCompactUsd(recommendation.targetPool?.tvlUsd ?? 0) },
            ]
          : [
              { label: "Baseline Real Yield", value: currentPool ? formatPercent(currentPool.realYieldApy) : "Pending" },
              { label: "Candidate Real Yield", value: bestCandidate ? formatPercent(bestCandidate.realYieldApy) : "None" },
              { label: "Yield Edge", value: currentPool && bestCandidate ? formatPercent(bestCandidate.realYieldApy - currentPool.realYieldApy) : "None" },
              { label: "Candidate Reward Share", value: bestCandidate ? formatRewardShare(bestCandidate.rewardShare) : "None" },
            ],
        details: recommendation?.rationale ?? [],
      }
    ),
    createLog(
      "MCP Layer",
      "MCP layer result",
      mcpStatus.mode === "connected"
        ? `MCP streaming monitor is connected and supports ${mcpStatus.supportedChainCount} chains.`
        : mcpStatus.mode === "fallback"
          ? `MCP is unavailable and has fallen back to static monitoring: ${mcpStatus.detail}`
          : `MCP monitoring error: ${mcpStatus.detail}`,
      "text-amber-400",
      "mcp",
      {
        status:
          mcpStatus.mode === "connected"
            ? "success"
            : mcpStatus.mode === "fallback"
              ? "warning"
              : "error",
        metrics: [
          { label: "Status", value: mcpStatus.mode },
          { label: "Supported Chains", value: String(mcpStatus.supportedChainCount) },
        ],
        details:
          mcpStatus.mode === "connected"
            ? [
                `Chain preview: ${mcpStatus.chainPreview.join(", ")}`,
                mcpStatus.detail,
              ]
            : [mcpStatus.detail],
      }
    ),
  ];

    if (isFresh) {
      snapshotLogs.push(
        createLog(
          "Strategy Narrator",
          "Periodic analysis updated",
          analysis.summary,
          "text-fuchsia-400",
          "analysis",
          {
            status: analysis.actionable ? "success" : "warning",
            metrics: [
              { label: "Provider", value: analysis.provider },
              { label: "Model", value: analysis.model },
              { label: "Verdict", value: analysis.actionable ? "Actionable" : "Keep Watching" },
            ],
            details: [`Strategy: ${analysis.strategy}`, ...analysis.rationale],
          }
        )
      );
    }

    const terminalLogs = appendTerminalLogs(snapshotLogs);

  return {
      generatedAt,
    universeSize: monitoredPools.length,
    currentPool,
    spotlightPools,
    recommendation,
      analysis,
    agents,
    terminalLogs,
    mcp: mcpStatus,
  };
}
