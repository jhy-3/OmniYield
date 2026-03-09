import dotenv from "dotenv";

dotenv.config();

export interface SafetyConfig {
  maxSingleRebalanceRatio: number;
  defaultSlippageBps: number;
  pollingIntervalMs: number;
  statusMaxWaitMs: number;
  utilizationHighRiskThreshold: number;
  npvSafetyFactor: number;
}

export interface AppConfig {
  safety: SafetyConfig;
  lifiApiUrl: string;
  whitelistPath: string;
  monitoringIntervalMs: number;
  poolMode: "headMining" | "costAveraging";
  whatIfSimulatorEnabled: boolean;
  defillama: {
    apiBase: string;
    yieldsBase: string;
    flowWindowMs: number;
    minTransferUsd: number;
    volumeToleranceRatio: number;
  };
  mcp: {
    enabled: boolean;
    /** 优先使用：官方托管 MCP 地址（如 https://mcp.li.quest/mcp），留空则使用 command+args 启动本地 stdio MCP */
    url: string;
    command: string;
    args: string[];
    quoteToolName: string;
    chainsToolName: string;
  };
}

const toNumber = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const toBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (!value) return fallback;
  return value.toLowerCase() === "true";
};

const toArgs = (value: string | undefined): string[] => {
  if (!value) return [];
  return value
    .split(" ")
    .map((s) => s.trim())
    .filter(Boolean);
};

export const config: AppConfig = {
  safety: {
    maxSingleRebalanceRatio: toNumber(
      process.env.MAX_SINGLE_REBALANCE_RATIO,
      0.3
    ),
    defaultSlippageBps: toNumber(process.env.DEFAULT_SLIPPAGE_BPS, 10),
    pollingIntervalMs: toNumber(process.env.STATUS_POLLING_INTERVAL_MS, 20000),
    statusMaxWaitMs: toNumber(process.env.STATUS_MAX_WAIT_MS, 15 * 60_000),
    utilizationHighRiskThreshold: toNumber(
      process.env.UTILIZATION_HIGH_RISK_THRESHOLD,
      0.85
    ),
    npvSafetyFactor: toNumber(process.env.NPV_SAFETY_FACTOR, 2),
  },
  lifiApiUrl: process.env.LIFI_API_URL ?? "https://li.quest/v1",
  whitelistPath: process.env.WHITELIST_PATH ?? "data/whitelist.json",
  monitoringIntervalMs: toNumber(
    process.env.MONITORING_INTERVAL_MS,
    60_000
  ),
  defillama: {
    apiBase: process.env.DEFILLAMA_API_BASE ?? "https://api.llama.fi",
    yieldsBase: process.env.DEFILLAMA_YIELDS_BASE ?? "https://yields.llama.fi",
    flowWindowMs: toNumber(process.env.DEFILLAMA_FLOW_WINDOW_MS, 5 * 60_000),
    minTransferUsd: toNumber(process.env.DEFILLAMA_MIN_TRANSFER_USD, 10_000),
    volumeToleranceRatio: toNumber(
      process.env.DEFILLAMA_VOLUME_TOLERANCE_RATIO,
      0.15
    ),
  },
  poolMode:
    process.env.TARGET_POOL_MODE === "costAveraging"
      ? "costAveraging"
      : "headMining",
  whatIfSimulatorEnabled:
    process.env.WHAT_IF_SIMULATOR_ENABLED !== "false",
  mcp: {
    enabled: toBoolean(process.env.LIFI_MCP_ENABLED, true),
    url: process.env.LIFI_MCP_URL?.trim() ?? "https://mcp.li.quest/mcp",
    command: process.env.LIFI_MCP_COMMAND ?? "npx",
    args:
      toArgs(process.env.LIFI_MCP_ARGS).length > 0
        ? toArgs(process.env.LIFI_MCP_ARGS)
        : ["-y", "@lifi/mcp-server"],
    quoteToolName: process.env.LIFI_MCP_QUOTE_TOOL ?? "get-quote",
    chainsToolName: process.env.LIFI_MCP_CHAINS_TOOL ?? "get-chains",
  },
};

