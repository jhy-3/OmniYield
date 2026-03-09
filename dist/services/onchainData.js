"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OnchainDataService = void 0;
const graphql_request_1 = require("graphql-request");
const axios_1 = __importDefault(require("axios"));
const SUPPORTED_CHAINS = [
    { chainId: 1, name: "Ethereum" },
    { chainId: 137, name: "Polygon" },
    { chainId: 42161, name: "Arbitrum" },
    { chainId: 10, name: "Optimism" },
    { chainId: 56, name: "BSC" },
    { chainId: 43114, name: "Avalanche" },
    { chainId: 8453, name: "Base" },
];
const CHAIN_ID_BY_NAME = new Map(SUPPORTED_CHAINS.map((chain) => [chain.name.toLowerCase(), chain.chainId]));
const CHAIN_NAME_BY_ID = new Map(SUPPORTED_CHAINS.map((chain) => [chain.chainId, chain.name]));
const TOKEN_REGISTRY = {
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
const DEFILLAMA_POOL_BASE_URL = "https://defillama.com/yields/pool";
const DEFAULT_PROTOCOL_HISTORY = 7;
const UNIVERSE_CACHE_TTL_MS = 30000;
class OnchainDataService {
    constructor() {
        this.universeCache = null;
        this.historyCache = new Map();
    }
    async fetchPoolMetrics(config) {
        const now = Math.floor(Date.now() / 1000);
        if (config.subgraphUrl && config.poolAddress && config.chainId != null) {
            try {
                const client = new graphql_request_1.GraphQLClient(config.subgraphUrl);
                const query = (0, graphql_request_1.gql) `
          query PoolMetrics($pool: String!) {
            reserve(id: $pool) {
              totalLiquidity
              totalBorrows
              liquidityRate
              variableBorrowRate
            }
          }
        `;
                const variables = { pool: config.poolAddress.toLowerCase() };
                const data = (await client.request(query, variables));
                const reserve = data.reserve;
                if (reserve) {
                    const totalSupply = BigInt(Math.floor(Number(reserve.totalLiquidity)));
                    const totalBorrows = BigInt(Math.floor(Number(reserve.totalBorrows)));
                    const utilization = totalSupply === 0n
                        ? 0
                        : Number(totalBorrows) / Number(totalSupply);
                    const baseApy = Number(reserve.liquidityRate) / 1e27;
                    const incentiveApy = 0;
                    return {
                        poolId: config.poolAddress,
                        protocol: config.protocol ?? "subgraph-pool",
                        chainId: config.chainId,
                        poolAddress: config.poolAddress,
                        assetSymbol: config.assetSymbol ?? "UNKNOWN",
                        normalizedSymbol: this.normalizeSymbol(config.assetSymbol ?? ""),
                        tokenAddress: this.resolveTokenAddress(this.normalizeSymbol(config.assetSymbol ?? ""), config.chainId),
                        poolUrl: this.buildPoolUrl(config.poolAddress),
                        totalBorrows,
                        totalSupply,
                        utilization,
                        baseApy,
                        incentiveApy,
                        realYieldApy: baseApy,
                        nominalApy: baseApy,
                        rewardShare: 0,
                        tvlUsdCurrent: Number(totalSupply),
                        health: utilization <= 0.45 ? "稳健" : utilization <= 0.72 ? "观察" : "高波动",
                        dataSource: "subgraph",
                        tvlHistory7d: [{ timestamp: now, tvlUsd: Number(totalSupply) }],
                        emissionRatePerSecond: 0,
                    };
                }
            }
            catch {
                // fall through to live market universe branch
            }
        }
        if (config.rpcUrl) {
            try {
                await axios_1.default.post(config.rpcUrl, {
                    jsonrpc: "2.0",
                    id: 1,
                    method: "eth_blockNumber",
                    params: [],
                });
            }
            catch {
                // ignore
            }
        }
        return this.fetchLivePoolMetrics(config);
    }
    async fetchMarketOpportunity(config) {
        const monitoredPools = await this.fetchLiveMarketPools(config.market);
        if (monitoredPools.length < 2) {
            throw new Error("可用真实多链池数量不足，无法构建迁移机会。");
        }
        const sourcePool = this.selectPool(monitoredPools, config.sourcePool, "source") ??
            this.selectBaselinePool(monitoredPools);
        const targetPool = this.selectPool(monitoredPools.filter((pool) => pool.poolId !== sourcePool.poolId), config.targetPool, "target", sourcePool) ?? this.selectOpportunityPool(monitoredPools, sourcePool);
        return {
            timestamp: Date.now(),
            sourcePool,
            targetPool,
            monitoredPools,
            universeSize: monitoredPools.length,
            discoveryMode: "dynamic",
        };
    }
    async fetchLivePoolMetrics(config) {
        const monitoredPools = await this.fetchLiveMarketPools({
            enabled: true,
            chainIds: config.chainId != null ? [config.chainId] : SUPPORTED_CHAINS.map((chain) => chain.chainId),
            assetSymbols: config.assetSymbol ? [config.assetSymbol] : Object.keys(TOKEN_REGISTRY),
            minTvlUsd: 100000,
            maxPools: 64,
        });
        const matched = this.selectPool(monitoredPools, config, "source");
        if (!matched) {
            throw new Error("未找到匹配的真实收益池，且不再回退到 mock 数据。");
        }
        return matched;
    }
    async fetchLiveMarketPools(market) {
        const universe = await this.loadYieldUniverse();
        const allowedChains = new Set((market.chainIds ?? []).map((chainId) => Number(chainId)));
        const allowedSymbols = new Set((market.assetSymbols ?? []).map((symbol) => this.normalizeSymbol(symbol)));
        const minTvlUsd = Number(market.minTvlUsd ?? 500000);
        const maxPools = Number(market.maxPools ?? 24);
        const filtered = universe
            .filter((pool) => {
            const chainId = CHAIN_ID_BY_NAME.get(pool.chain.toLowerCase());
            const normalizedSymbol = this.normalizeSymbol(pool.symbol);
            const tvlUsd = this.toFiniteNumber(pool.tvlUsd);
            return (chainId != null &&
                this.isPureStablePoolSymbol(pool.symbol) &&
                (allowedChains.size === 0 || allowedChains.has(chainId)) &&
                (allowedSymbols.size === 0 || allowedSymbols.has(normalizedSymbol)) &&
                tvlUsd >= minTvlUsd);
        })
            .sort((left, right) => this.rankLivePool(right) - this.rankLivePool(left))
            .slice(0, Math.max(maxPools, 8));
        return Promise.all(filtered.map((pool) => this.buildLivePoolMetrics(pool)));
    }
    async loadYieldUniverse() {
        if (this.universeCache && this.universeCache.expiresAt > Date.now()) {
            return this.universeCache.pools;
        }
        const response = await axios_1.default.get("https://yields.llama.fi/pools", {
            timeout: 45000,
            headers: { Accept: "application/json" },
        });
        const pools = Array.isArray(response.data?.data) ? response.data.data : [];
        this.universeCache = {
            pools,
            expiresAt: Date.now() + UNIVERSE_CACHE_TTL_MS,
        };
        return pools;
    }
    async buildLivePoolMetrics(item) {
        const chainId = CHAIN_ID_BY_NAME.get(item.chain.toLowerCase());
        if (chainId == null) {
            throw new Error(`不支持的链: ${item.chain}`);
        }
        const normalizedSymbol = this.normalizeSymbol(item.symbol);
        const tvlUsd = this.toFiniteNumber(item.tvlUsd);
        const nominalApyPct = this.clamp(this.toFiniteNumber(item.apy), -100, 300);
        const baseApyPct = this.clamp(this.toFiniteNumber(item.apyBase), -100, 300);
        const rewardApyPct = this.clamp(this.toFiniteNumber(item.apyReward), 0, 300);
        const realYieldPct = this.clamp(baseApyPct > 0 ? baseApyPct : nominalApyPct - rewardApyPct, -100, 300);
        const rewardShare = nominalApyPct > 0 ? this.clamp(rewardApyPct / nominalApyPct, 0, 1) : 0;
        const utilization = this.deriveUtilization(tvlUsd, rewardShare, realYieldPct);
        const totalSupply = BigInt(Math.max(1, Math.round(tvlUsd * 1000000)));
        const totalBorrows = BigInt(Math.round(Number(totalSupply) * utilization));
        const tokenAddress = this.resolveTokenAddress(normalizedSymbol, chainId);
        return {
            poolId: item.pool,
            protocol: item.project,
            chainId,
            poolAddress: item.pool,
            assetSymbol: item.symbol,
            normalizedSymbol,
            tokenAddress,
            poolUrl: this.buildPoolUrl(item.pool),
            totalBorrows,
            totalSupply,
            utilization,
            baseApy: baseApyPct / 100,
            incentiveApy: rewardApyPct / 100,
            realYieldApy: realYieldPct / 100,
            nominalApy: nominalApyPct / 100,
            rewardShare,
            tvlUsdCurrent: tvlUsd,
            health: this.deriveHealth(tvlUsd, rewardShare),
            dataSource: "llama",
            tvlHistory7d: await this.loadProtocolHistory(item.project, chainId, tvlUsd),
            emissionRatePerSecond: rewardApyPct > 0 ? rewardApyPct / (365 * 24 * 60 * 60) : 0,
        };
    }
    async loadProtocolHistory(protocol, chainId, fallbackTvlUsd) {
        const cacheKey = `${protocol}|${chainId}`;
        const cached = this.historyCache.get(cacheKey);
        if (cached) {
            return cached;
        }
        try {
            const chainName = CHAIN_NAME_BY_ID.get(chainId);
            const response = await axios_1.default.get(`https://api.llama.fi/protocol/${protocol}`, {
                timeout: 30000,
                headers: { Accept: "application/json" },
            });
            const entries = chainName
                ? response.data.chainTvls?.[chainName]?.tvl ?? []
                : [];
            if (entries.length > 0) {
                const history = entries
                    .slice(-DEFAULT_PROTOCOL_HISTORY)
                    .map((entry) => ({ timestamp: entry.date, tvlUsd: this.toFiniteNumber(entry.totalLiquidityUSD) }))
                    .filter((entry) => entry.tvlUsd > 0);
                if (history.length > 0) {
                    this.historyCache.set(cacheKey, history);
                    return history;
                }
            }
        }
        catch {
            // ignore and return single-point live TVL below
        }
        const fallback = [{ timestamp: Math.floor(Date.now() / 1000), tvlUsd: fallbackTvlUsd }];
        this.historyCache.set(cacheKey, fallback);
        return fallback;
    }
    selectPool(pools, config, role, anchor) {
        const protocol = config.protocol?.trim().toLowerCase();
        const chainId = config.chainId;
        const poolAddress = config.poolAddress?.trim().toLowerCase();
        const normalizedSymbol = config.assetSymbol
            ? this.normalizeSymbol(config.assetSymbol)
            : anchor?.normalizedSymbol;
        const candidates = pools.filter((pool) => {
            if (protocol && pool.protocol.toLowerCase() !== protocol)
                return false;
            if (chainId != null && pool.chainId !== chainId)
                return false;
            if (poolAddress && pool.poolAddress.toLowerCase() !== poolAddress && (pool.poolId ?? "").toLowerCase() !== poolAddress) {
                return false;
            }
            if (normalizedSymbol && pool.normalizedSymbol !== normalizedSymbol)
                return false;
            if (role === "target" && anchor && pool.poolId === anchor.poolId)
                return false;
            return true;
        });
        if (candidates.length === 0) {
            return null;
        }
        if (role === "target" && anchor) {
            return candidates
                .sort((left, right) => this.rankTargetPool(right, anchor) - this.rankTargetPool(left, anchor))[0];
        }
        return candidates.sort((left, right) => this.rankLivePool(right) - this.rankLivePool(left))[0];
    }
    selectBaselinePool(pools) {
        return [...pools].sort((left, right) => this.rankBaselinePool(right) - this.rankBaselinePool(left))[0];
    }
    selectOpportunityPool(pools, sourcePool) {
        const best = pools
            .filter((pool) => pool.poolId !== sourcePool.poolId &&
            pool.chainId !== sourcePool.chainId &&
            pool.normalizedSymbol === sourcePool.normalizedSymbol)
            .sort((left, right) => this.rankTargetPool(right, sourcePool) - this.rankTargetPool(left, sourcePool))[0];
        return best ?? sourcePool;
    }
    rankBaselinePool(pool) {
        const tvlScore = Math.log10(Math.max(pool.tvlUsdCurrent ?? 1, 1)) * 2.8;
        return tvlScore + pool.realYieldApy * 100 - (pool.rewardShare ?? 0) * 8 - pool.utilization * 4;
    }
    rankTargetPool(pool, sourcePool) {
        const yieldDelta = (pool.realYieldApy - sourcePool.realYieldApy) * 100;
        const tvlScore = Math.log10(Math.max(pool.tvlUsdCurrent ?? 1, 1)) * 2;
        return yieldDelta * 4 + tvlScore - (pool.rewardShare ?? 0) * 10 - pool.utilization * 6;
    }
    rankLivePool(pool) {
        const isMetricsPool = "realYieldApy" in pool;
        const tvlUsd = this.toFiniteNumber(isMetricsPool ? pool.tvlUsdCurrent : pool.tvlUsd);
        const nominal = this.toFiniteNumber(isMetricsPool ? pool.nominalApy : pool.apy);
        const rewardShare = isMetricsPool
            ? this.toFiniteNumber(pool.rewardShare)
            : this.deriveRewardShare(pool.apy, pool.apyReward);
        return nominal + Math.log10(Math.max(tvlUsd, 1)) * 2 - rewardShare * 12;
    }
    deriveRewardShare(apy, apyReward) {
        const nominal = this.toFiniteNumber(apy);
        const reward = this.toFiniteNumber(apyReward);
        return nominal > 0 ? this.clamp(reward / nominal, 0, 1) : 0;
    }
    deriveUtilization(tvlUsd, rewardShare, realYieldPct) {
        const tvlComponent = 1 - this.clamp(Math.log10(Math.max(tvlUsd, 1)) / 8, 0.18, 0.82);
        const yieldComponent = this.clamp(realYieldPct / 300, 0, 1) * 0.18;
        return this.clamp(0.24 + rewardShare * 0.36 + tvlComponent * 0.22 + yieldComponent, 0.12, 0.88);
    }
    deriveHealth(tvlUsd, rewardShare) {
        if (tvlUsd >= 10000000 && rewardShare <= 0.35)
            return "稳健";
        if (tvlUsd >= 2000000 && rewardShare <= 0.6)
            return "观察";
        return "高波动";
    }
    stripSymbolAnnotations(symbol) {
        return symbol.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
    }
    isCompositePoolSymbol(symbol) {
        const stripped = this.stripSymbolAnnotations(symbol.toUpperCase());
        return /[A-Z0-9.][\s]*[-/+:|][\s]*[A-Z0-9.]/.test(stripped);
    }
    isPureStablePoolSymbol(symbol) {
        return /USDC|USDT|DAI/i.test(symbol) && !this.isCompositePoolSymbol(symbol);
    }
    normalizeSymbol(symbol) {
        const upper = symbol.toUpperCase();
        if (upper.includes("USDC"))
            return "USDC";
        if (upper.includes("USDT"))
            return "USDT";
        if (upper.includes("DAI"))
            return "DAI";
        return upper.trim();
    }
    resolveTokenAddress(symbol, chainId) {
        return TOKEN_REGISTRY[symbol]?.[chainId];
    }
    buildPoolUrl(poolId) {
        return `${DEFILLAMA_POOL_BASE_URL}/${encodeURIComponent(poolId)}`;
    }
    toFiniteNumber(value) {
        const numberValue = Number(value ?? 0);
        return Number.isFinite(numberValue) ? numberValue : 0;
    }
    clamp(value, min, max) {
        return Math.min(Math.max(value, min), max);
    }
}
exports.OnchainDataService = OnchainDataService;
