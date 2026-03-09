"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.fetchProtocols = fetchProtocols;
exports.fetchChainsTvl = fetchChainsTvl;
exports.fetchProtocolTvl = fetchProtocolTvl;
exports.fetchYieldPools = fetchYieldPools;
exports.buildProtocolTvlSnapshotFromYields = buildProtocolTvlSnapshotFromYields;
exports.buildProtocolTvlSnapshot = buildProtocolTvlSnapshot;
const axios_1 = __importDefault(require("axios"));
const config_1 = require("../config");
const api = axios_1.default.create({
    timeout: 30000,
    headers: { Accept: "application/json" },
});
/**
 * 从 DeFiLlama 获取协议列表（含 TVL、按链分布）
 * 使用免费 API: api.llama.fi
 */
async function fetchProtocols() {
    const base = config_1.config.defillama.apiBase.replace(/\/$/, "");
    const res = await api.get(`${base}/api/protocols`);
    if (!Array.isArray(res.data))
        return [];
    return res.data;
}
/**
 * 获取各链当前 TVL（免费 API）
 */
async function fetchChainsTvl() {
    const base = config_1.config.defillama.apiBase.replace(/\/$/, "");
    const res = await api.get(`${base}/api/v2/chains`);
    if (!Array.isArray(res.data))
        return [];
    return res.data;
}
/**
 * 获取单协议详情（含按链 TVL），用于计算流动
 */
async function fetchProtocolTvl(protocolSlug) {
    const base = config_1.config.defillama.apiBase.replace(/\/$/, "");
    const res = await api.get(`${base}/api/protocol/${protocolSlug}`);
    return res.data;
}
/**
 * 从 DeFiLlama Yields 获取收益池列表（免费：yields.llama.fi）
 * 可选按链、按项目过滤
 */
async function fetchYieldPools(options) {
    const base = config_1.config.defillama.yieldsBase.replace(/\/$/, "");
    const params = {};
    if (options?.chain)
        params.chain = options.chain;
    if (options?.project)
        params.project = options.project;
    const res = await api.get(`${base}/pools`, {
        params,
    });
    const data = res.data?.data ?? res.data;
    if (!Array.isArray(data))
        return [];
    return data;
}
/**
 * 从 Yields 池数据按 (project, chain) 聚合为协议×链 TVL 快照
 */
async function buildProtocolTvlSnapshotFromYields() {
    const base = config_1.config.defillama.yieldsBase.replace(/\/$/, "");
    const res = await api.get(`${base}/pools`, {
        timeout: 45000,
    });
    const data = res.data?.data ?? res.data;
    const pools = Array.isArray(data) ? data : [];
    const now = Date.now();
    const agg = new Map();
    for (const p of pools) {
        const chain = p.chain ?? "";
        const protocol = p.project ?? "unknown";
        const tvl = Number(p.tvlUsd ?? 0);
        if (!chain || !Number.isFinite(tvl) || tvl <= 0)
            continue;
        const key = `${protocol}|${chain}`;
        agg.set(key, (agg.get(key) ?? 0) + tvl);
    }
    return Array.from(agg.entries()).map(([k, tvlUsd]) => {
        const [protocol, chain] = k.split("|");
        return { protocol, chain, tvlUsd, timestamp: now };
    });
}
/**
 * 构建当前协议×链 TVL 快照（用于后续流动检测）
 * 优先使用 api.llama.fi/protocols；失败则用 yields.llama.fi/pools 按 (project, chain) 聚合
 */
async function buildProtocolTvlSnapshot() {
    const now = Date.now();
    try {
        const protocols = await fetchProtocols();
        if (protocols.length > 0) {
            const snapshot = [];
            for (const p of protocols) {
                if (!p.chains || !Array.isArray(p.chains))
                    continue;
                const chainTvls = p.chainTvls;
                if (chainTvls && typeof chainTvls === "object") {
                    for (const [chain, tvl] of Object.entries(chainTvls)) {
                        const num = typeof tvl === "number" ? tvl : Number(tvl?.tvl ?? 0);
                        if (Number.isFinite(num) && num > 0) {
                            snapshot.push({
                                protocol: p.name,
                                chain: String(chain),
                                tvlUsd: num,
                                timestamp: now,
                            });
                        }
                    }
                }
                else {
                    const total = Number(p.tvl);
                    if (Number.isFinite(total) && total > 0 && p.chains.length > 0) {
                        const perChain = total / p.chains.length;
                        for (const chain of p.chains) {
                            snapshot.push({
                                protocol: p.name,
                                chain: String(chain),
                                tvlUsd: perChain,
                                timestamp: now,
                            });
                        }
                    }
                }
            }
            return snapshot;
        }
    }
    catch (_) {
        // api.llama.fi 可能 404，回退到 yields
    }
    return buildProtocolTvlSnapshotFromYields();
}
