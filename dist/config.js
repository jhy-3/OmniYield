"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const toNumber = (value, fallback) => {
    if (!value)
        return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
};
const toBoolean = (value, fallback) => {
    if (!value)
        return fallback;
    return value.toLowerCase() === "true";
};
const toArgs = (value) => {
    if (!value)
        return [];
    return value
        .split(" ")
        .map((s) => s.trim())
        .filter(Boolean);
};
exports.config = {
    safety: {
        maxSingleRebalanceRatio: toNumber(process.env.MAX_SINGLE_REBALANCE_RATIO, 0.3),
        defaultSlippageBps: toNumber(process.env.DEFAULT_SLIPPAGE_BPS, 10),
        pollingIntervalMs: toNumber(process.env.STATUS_POLLING_INTERVAL_MS, 20000),
        statusMaxWaitMs: toNumber(process.env.STATUS_MAX_WAIT_MS, 15 * 60000),
        utilizationHighRiskThreshold: toNumber(process.env.UTILIZATION_HIGH_RISK_THRESHOLD, 0.85),
        npvSafetyFactor: toNumber(process.env.NPV_SAFETY_FACTOR, 2),
    },
    lifiApiUrl: process.env.LIFI_API_URL ?? "https://li.quest/v1",
    whitelistPath: process.env.WHITELIST_PATH ?? "data/whitelist.json",
    monitoringIntervalMs: toNumber(process.env.MONITORING_INTERVAL_MS, 60000),
    defillama: {
        apiBase: process.env.DEFILLAMA_API_BASE ?? "https://api.llama.fi",
        yieldsBase: process.env.DEFILLAMA_YIELDS_BASE ?? "https://yields.llama.fi",
        flowWindowMs: toNumber(process.env.DEFILLAMA_FLOW_WINDOW_MS, 5 * 60000),
        minTransferUsd: toNumber(process.env.DEFILLAMA_MIN_TRANSFER_USD, 10000),
        volumeToleranceRatio: toNumber(process.env.DEFILLAMA_VOLUME_TOLERANCE_RATIO, 0.15),
    },
    poolMode: process.env.TARGET_POOL_MODE === "costAveraging"
        ? "costAveraging"
        : "headMining",
    whatIfSimulatorEnabled: process.env.WHAT_IF_SIMULATOR_ENABLED !== "false",
    mcp: {
        enabled: toBoolean(process.env.LIFI_MCP_ENABLED, true),
        url: process.env.LIFI_MCP_URL?.trim() ?? "https://mcp.li.quest/mcp",
        command: process.env.LIFI_MCP_COMMAND ?? "npx",
        args: toArgs(process.env.LIFI_MCP_ARGS).length > 0
            ? toArgs(process.env.LIFI_MCP_ARGS)
            : ["-y", "@lifi/mcp-server"],
        quoteToolName: process.env.LIFI_MCP_QUOTE_TOOL ?? "get-quote",
        chainsToolName: process.env.LIFI_MCP_CHAINS_TOOL ?? "get-chains",
    },
};
