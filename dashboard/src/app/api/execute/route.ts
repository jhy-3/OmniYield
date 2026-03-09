import { NextResponse } from "next/server";
import { fetchExecutionPreviewData } from "@/lib/lifi";
import { buildMonitorSnapshot } from "@/lib/market";
import { getServerEnv, getServerNumberEnv } from "@/lib/serverEnv";
import { ExecuteResponse, TerminalLogItem } from "@/types/agent";

export const dynamic = "force-dynamic";

const DEFAULT_PREVIEW_ADDRESS =
  getServerEnv("EXECUTOR_PREVIEW_ADDRESS") ||
  "0x1111111111111111111111111111111111111111";
const DEFAULT_NOTIONAL_USD = getServerNumberEnv("NOTIONAL_USD", 5000);
const DEFAULT_SLIPPAGE_BPS = getServerNumberEnv("DEFAULT_SLIPPAGE_BPS", 30);
const STABLE_TOKEN_DECIMALS = 6;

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
    id: `${suffix}-${Date.now()}`,
    role,
    title,
    summary,
    details: options?.details ?? [],
    metrics: options?.metrics,
    status: options?.status ?? "info",
    color,
    ts: new Date().toTimeString().slice(0, 8),
  };
}

export async function POST() {
  try {
    const snapshot = await buildMonitorSnapshot();
    const recommendation = snapshot.recommendation;

    if (!recommendation?.actionable || !recommendation.targetPool?.tokenAddress) {
      const response: ExecuteResponse = {
        generatedAt: new Date().toISOString(),
        stage: "skipped",
        message: "There is no qualifying actionable migration opportunity right now. The system will continue monitoring automatically.",
        recommendation,
        route: null,
        routes: [],
        breakEven: null,
        readiness: null,
        zapPreview: null,
        terminalLogs: [
          ...snapshot.terminalLogs,
          createLog(
            "Executor",
            "Execution verdict: skipped",
            "Manual trigger re-evaluation completed: no cross-chain plan needs to be executed right now.",
            "text-emerald-400",
            "skip",
            {
              status: "warning",
              details: recommendation?.rationale ?? ["The system remains in monitoring mode."],
            }
          ),
        ],
      };

      return NextResponse.json(response, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const fromAmount = `${Math.round(DEFAULT_NOTIONAL_USD * 10 ** STABLE_TOKEN_DECIMALS)}`;
    const executionPreview = await fetchExecutionPreviewData({
      fromChainId: recommendation.sourcePool.chainId,
      toChainId: recommendation.targetPool.chainId,
      fromTokenAddress: recommendation.sourcePool.tokenAddress!,
      toTokenAddress: recommendation.targetPool.tokenAddress,
      fromAmount,
      fromAddress: DEFAULT_PREVIEW_ADDRESS,
      toAddress: DEFAULT_PREVIEW_ADDRESS,
      fromSymbol: recommendation.sourcePool.normalizedSymbol,
      toSymbol: recommendation.targetPool.normalizedSymbol,
      fromChainName: recommendation.sourcePool.chain,
      toChainName: recommendation.targetPool.chain,
      slippageBps: DEFAULT_SLIPPAGE_BPS,
      amountUsd: DEFAULT_NOTIONAL_USD,
      sourceRealYieldApy: recommendation.sourcePool.realYieldApy,
      targetRealYieldApy: recommendation.targetPool.realYieldApy,
      targetProtocol: recommendation.targetPool.protocol,
    });
    const route = executionPreview.selectedRoute;
    const routeNet7Summary =
      route?.netAfter7DaysUsd != null
        ? `$${route.netAfter7DaysUsd.toFixed(2)}`
        : "No positive net return yet";

    const response: ExecuteResponse = {
      generatedAt: new Date().toISOString(),
      stage: "ready",
      message: "The latest LI.FI MCP quote has been generated from the manual trigger. Only unsigned route previews are returned, and no transaction will be broadcast automatically.",
      recommendation,
      route: route ?? null,
      routes: executionPreview.routes,
      breakEven: executionPreview.breakEven,
      readiness: executionPreview.readiness,
      zapPreview: executionPreview.zapPreview,
      terminalLogs: [
        ...snapshot.terminalLogs,
        createLog(
          "MCP Layer",
          "MCP quote result",
          `Manual trigger received. Requested a LI.FI quote from ${recommendation.sourcePool.chain} to ${recommendation.targetPool.chain}.`,
          "text-amber-400",
          "quote",
          {
            status: "success",
            metrics: [
              { label: "Source Chain", value: recommendation.sourcePool.chain },
              { label: "Target Chain", value: recommendation.targetPool.chain },
              { label: "Amount", value: `$${DEFAULT_NOTIONAL_USD}` },
              { label: "Candidate Routes", value: String(executionPreview.routes.length) },
            ],
            details: [
              `Source pool real yield: ${recommendation.sourcePool.realYieldApy.toFixed(2)}%. Target pool real yield: ${recommendation.targetPool.realYieldApy.toFixed(2)}%.`,
              route
                ? `Current primary route: ${route.bridgeName}. Total friction cost is about $${route.totalCostUsd.toFixed(2)}, and 7-day net return is ${routeNet7Summary}.`
                : "No primary route could be selected. Only the candidate route list is available right now.",
            ],
          }
        ),
        createLog(
          "Executor",
          "Executor status",
          executionPreview.readiness?.overallReady
            ? "An unsigned route preview has been generated. The wallet meets the execution prerequisites and can move to the signing stage."
            : "An unsigned route preview has been generated, but wallet readiness is not satisfied yet. Balance, allowance, or gas requirements must be completed first.",
          "text-emerald-400",
          "executor",
          {
            status: executionPreview.readiness?.overallReady ? "success" : "warning",
            metrics: route
              ? [
                  { label: "Estimated Received", value: route.toAmountMin },
                  { label: "Total Cost", value: `$${route.totalCostUsd.toFixed(2)}` },
                  { label: "Bridge", value: route.bridgeName },
                  {
                    label: "Break-even",
                    value: executionPreview.breakEven?.breakEvenDays != null
                      ? `${executionPreview.breakEven.breakEvenDays.toFixed(1)} days`
                      : "No positive net return yet",
                  },
                ]
              : undefined,
            details: [
              ...(executionPreview.readiness?.messages ?? []),
              route?.rankingReason ?? "",
              executionPreview.zapPreview?.summary ?? "",
            ].filter(Boolean),
          }
        ),
      ],
    };

    return NextResponse.json(response, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    const response: ExecuteResponse = {
      generatedAt: new Date().toISOString(),
      stage: "error",
      message,
      recommendation: null,
      route: null,
      routes: [],
      breakEven: null,
      readiness: null,
      zapPreview: null,
      terminalLogs: [
        createLog(
          "MCP Layer",
          "MCP quote failed",
          `Manual quote failed: ${message}`,
          "text-red-400",
          "error",
          {
            status: "error",
            details: ["Check the LI.FI interface, token mapping, and network connectivity."],
          }
        ),
      ],
    };

    return NextResponse.json(response, {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
