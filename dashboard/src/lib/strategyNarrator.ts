import type {
  InvestmentRecommendation,
  MarketAnalysis,
  McpStreamStatus,
  MonitoredPool,
} from "@/types/agent";

export interface StrategyNarratorInput {
  generatedAt: string;
  universeSize: number;
  currentPool: MonitoredPool | null;
  recommendation: InvestmentRecommendation | null;
  mcpStatus: McpStreamStatus;
  spotlightPools: MonitoredPool[];
}

interface ChatCompletionChoice {
  message?: {
    content?: string;
  };
}

interface ChatCompletionResponse {
  choices?: ChatCompletionChoice[];
}

const DEFAULT_RIGHTCODES_ENDPOINT = "https://www.right.codes/codex/v1/chat/completions";
const DEFAULT_RIGHTCODES_MODEL = "gpt-5.4";
const NON_ACTIONABLE_SECTION_LABELS = ["Yield Edge", "Cost", "Reward Dependency", "MCP Availability"] as const;

function withSectionLabel(label: (typeof NON_ACTIONABLE_SECTION_LABELS)[number], content: string): string {
  return `${label}: ${content}`;
}

function buildNonActionableSections(input: StrategyNarratorInput): string[] {
  const { currentPool, recommendation, mcpStatus } = input;
  const bestKnownTarget = recommendation?.targetPool ?? null;

  if (!currentPool) {
    return [
      withSectionLabel("Yield Edge", "No baseline pool is confirmed yet, so a reliable cross-chain yield comparison cannot be established."),
      withSectionLabel("Cost", "Without a clear baseline pool and target pool, entering the quoting stage would only add unnecessary gas and bridge costs."),
      withSectionLabel("Reward Dependency", "There is not enough context yet to determine whether candidate reward dependency is sustainable."),
      withSectionLabel("MCP Availability", `Current MCP status: ${mcpStatus.mode}. ${mcpStatus.detail}`),
    ];
  }

  return [
    withSectionLabel(
      "Yield Edge",
      bestKnownTarget
        ? `Target real yield is ${bestKnownTarget.realYieldApy.toFixed(2)}%, baseline real yield is ${currentPool.realYieldApy.toFixed(2)}%, but the current signal is still not strong enough to support migration.`
        : `Baseline real yield is ${currentPool.realYieldApy.toFixed(2)}%, and no target pool has formed a clear advantage yet.`
    ),
    withSectionLabel("Cost", "Until the yield edge clearly covers gas, bridge fees, and potential slippage, the flow should not move into LI.FI quoting or migration."),
    withSectionLabel(
      "Reward Dependency",
      bestKnownTarget
        ? `Target reward share is ${(bestKnownTarget.rewardShare * 100).toFixed(0)}% and pool health is ${bestKnownTarget.health}.`
        : `Baseline reward share is ${(currentPool.rewardShare * 100).toFixed(0)}%, and no more resilient alternative has been found.`
    ),
    withSectionLabel("MCP Availability", `Current MCP status: ${mcpStatus.mode}. ${mcpStatus.detail}`),
  ];
}

function normalizeNonActionableRationale(rationale: string[], fallback: string[]): string[] {
  const cleaned = rationale.filter((item) => item.trim().length > 0).slice(0, 4);
  return NON_ACTIONABLE_SECTION_LABELS.map((label, index) => {
    const candidate = cleaned[index] ?? fallback[index];
    return candidate.startsWith(`${label}:`) ? candidate : withSectionLabel(label, candidate);
  });
}

function buildHeuristicAnalysis(input: StrategyNarratorInput): MarketAnalysis {
  const { currentPool, recommendation, spotlightPools } = input;
  const targetPool = recommendation?.targetPool ?? null;
  const actionable = Boolean(recommendation?.actionable && targetPool);
  const activeRecommendation = actionable && recommendation ? recommendation : null;
  const topProtocols = spotlightPools.slice(0, 3).map((pool) => `${pool.chain}/${pool.protocol}/${pool.symbol}`);

  if (!currentPool) {
    return {
      generatedAt: input.generatedAt,
      provider: "heuristic",
      model: "heuristic-monitor",
      actionable: false,
      summary: `The current candidate universe contains ${input.universeSize} pools, but no executable baseline pool has been confirmed yet.`,
      strategy: "Keep monitoring and do not initiate a migration.",
      rationale: buildNonActionableSections(input),
    };
  }

  if (!activeRecommendation || !targetPool) {
    return {
      generatedAt: input.generatedAt,
      provider: "heuristic",
      model: "heuristic-monitor",
      actionable: false,
      summary: `The current baseline pool is ${currentPool.chain} ${currentPool.protocol} ${currentPool.symbol}, and no strong enough stablecoin cross-chain opportunity has been identified yet.`,
      strategy: "Do not migrate yet. Hold the current position and continue watching yield edge, TVL stability, and reward-share changes.",
      rationale: buildNonActionableSections(input),
    };
  }

  return {
    generatedAt: input.generatedAt,
    provider: "heuristic",
    model: "heuristic-monitor",
    actionable: true,
    summary: `Actionable opportunity found: ${currentPool.chain} ${currentPool.protocol} ${currentPool.symbol} -> ${targetPool.chain} ${targetPool.protocol} ${targetPool.symbol}.`,
    strategy: `Prepare cross-chain quoting and prioritize the lowest-friction route from ${currentPool.chain} to ${targetPool.chain}.`,
    rationale: [
      `Real yield edge: ${activeRecommendation.yieldDeltaApy.toFixed(2)}%. Target TVL: ${Math.round(targetPool.tvlUsd).toLocaleString("en-US")} USD.`,
      `Target pool health: ${targetPool.health}. Reward dependency: ${(targetPool.rewardShare * 100).toFixed(0)}%.`,
      `MCP status: ${input.mcpStatus.detail}`,
    ],
  };
}

function safeJsonParse(raw: string): Record<string, unknown> | null {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function normalizeAnalysis(
  raw: Record<string, unknown>,
  fallback: MarketAnalysis,
  provider: MarketAnalysis["provider"],
  model: string,
  generatedAt: string
): MarketAnalysis {
  const actionable = typeof raw.actionable === "boolean" ? raw.actionable : fallback.actionable;
  const rationale = Array.isArray(raw.rationale)
    ? raw.rationale.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 4)
    : fallback.rationale;

  return {
    generatedAt,
    provider,
    model,
    actionable,
    summary:
      typeof raw.summary === "string" && raw.summary.trim().length > 0
        ? raw.summary.trim()
        : fallback.summary,
    strategy:
      typeof raw.strategy === "string" && raw.strategy.trim().length > 0
        ? raw.strategy.trim()
        : fallback.strategy,
    rationale: actionable ? rationale : normalizeNonActionableRationale(rationale, fallback.rationale),
  };
}

export async function generateStrategyAnalysis(
  input: StrategyNarratorInput
): Promise<MarketAnalysis> {
  const fallback = buildHeuristicAnalysis(input);
  const apiKey =
    process.env.RIGHTCODES_API_KEY?.trim() ||
    process.env.RC_API_KEY?.trim() ||
    process.env.API_key?.trim();

  if (!apiKey) {
    return fallback;
  }

  const endpoint =
    process.env.RIGHTCODES_BASE_URL?.trim() || DEFAULT_RIGHTCODES_ENDPOINT;
  const model = process.env.RIGHTCODES_MODEL?.trim() || DEFAULT_RIGHTCODES_MODEL;
  const prompt = [
    "You are OmniYield's quantitative strategy summary agent.",
    "Based on the live monitoring data, return a concise and professional English analysis.",
    "Requirements:",
    "1. Return JSON only.",
    '2. The JSON structure must be {"actionable": boolean, "summary": string, "strategy": string, "rationale": string[]}.',
    "3. The strategy field must clearly state either the execution plan or the decision to not execute and keep monitoring.",
    "4. If actionable=false, rationale must contain exactly 4 items in this fixed order: Yield Edge, Cost, Reward Dependency, MCP Availability.",
    "5. Each rationale item must start with its section label, for example: Yield Edge: ...",
    "6. Each item must include concrete data, threshold comparisons, or explicit availability states. Avoid vague language.",
    "7. Do not use Markdown. Do not include any explanation outside the JSON.",
    `Monitoring data: ${JSON.stringify({
      generatedAt: input.generatedAt,
      universeSize: input.universeSize,
      mcpStatus: input.mcpStatus,
      currentPool: input.currentPool,
      recommendation: input.recommendation,
      spotlightPools: input.spotlightPools.slice(0, 6),
    })}`,
  ].join("\n");

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        stream: false,
        temperature: 0.2,
        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      return {
        ...fallback,
        summary: `LLM analysis is temporarily unavailable. Falling back to the rules-based summary. Status code ${response.status}.`,
      };
    }

    const json = (await response.json()) as ChatCompletionResponse;
    const content = json.choices?.[0]?.message?.content?.trim();
    if (!content) {
      return fallback;
    }

    const parsed = safeJsonParse(content);
    if (!parsed) {
      return {
        ...fallback,
        summary: fallback.summary,
        rationale: [...fallback.rationale, "The LLM response could not be parsed as JSON, so the rules-based summary was used instead."].slice(0, 4),
      };
    }

    return normalizeAnalysis(parsed, fallback, "rightcodes", model, input.generatedAt);
  } catch {
    return fallback;
  }
}