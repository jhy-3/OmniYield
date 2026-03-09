import { GraphQLClient, gql } from "graphql-request";
import axios from "axios";
import { PoolMetrics } from "../types";
import type { DataIndexerConfig, PoolWatchConfig } from "../agents/dataIndexer";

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

interface CachedUniverse {
  expiresAt: number;
  pools: YieldPoolApiItem[];
}

interface ChainDescriptor {
  chainId: number;
  name: string;
}

const SUPPORTED_CHAINS: ChainDescriptor[] = [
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

const CHAIN_NAME_BY_ID = new Map(
  SUPPORTED_CHAINS.map((chain) => [chain.chainId, chain.name])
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
const SUPPORTED_STABLE_SYMBOL_SET = new Set<string>(SUPPORTED_STABLE_SYMBOLS);
const MIN_BASELINE_TVL_USD = Number(process.env.MONITOR_MIN_BASELINE_TVL_USD ?? 10_000_000);
const RELAXED_BASELINE_TVL_USD = Number(process.env.MONITOR_RELAXED_BASELINE_TVL_USD ?? 2_000_000);
const MAX_BASELINE_REWARD_SHARE = Number(process.env.MONITOR_MAX_BASELINE_REWARD_SHARE ?? 0.35);
const MAX_BASELINE_REAL_YIELD_APY = Number(process.env.MONITOR_MAX_BASELINE_REAL_YIELD_APY ?? 25) / 100;
const BASELINE_REAL_YIELD_SOFT_CAP_APY = Number(process.env.MONITOR_BASELINE_REAL_YIELD_SOFT_CAP_APY ?? 15) / 100;
const MIN_TARGET_YIELD_EDGE_APY = Number(process.env.MONITOR_MIN_ACTIONABLE_YIELD_EDGE_APY ?? 0.35) / 100;
const MAX_TARGET_REWARD_SHARE = Number(process.env.MONITOR_MAX_ACTIONABLE_REWARD_SHARE ?? 0.7);
const BASELINE_PROTOCOL_ALLOWLIST = new Set(
  (process.env.MONITOR_BASELINE_PROTOCOL_ALLOWLIST ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
);

const DEFILLAMA_POOL_BASE_URL = "https://defillama.com/yields/pool";
const DEFAULT_PROTOCOL_HISTORY = 7;
const UNIVERSE_CACHE_TTL_MS = 30_000;

interface PoolConfig {
  protocol?: string;
  chainId?: number;
  poolAddress?: string;
  assetSymbol?: string;
  subgraphUrl?: string;
  rpcUrl?: string;
}

export class OnchainDataService {
  private universeCache: CachedUniverse | null = null;
  private historyCache = new Map<string, Array<{ timestamp: number; tvlUsd: number }>>();

  async fetchPoolMetrics(config: PoolConfig): Promise<PoolMetrics> {
    const now = Math.floor(Date.now() / 1000);

    if (config.subgraphUrl && config.poolAddress && config.chainId != null) {
      try {
        const client = new GraphQLClient(config.subgraphUrl);

        const query = gql`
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
        const data = (await client.request(query, variables)) as any;

        const reserve = data.reserve;
        if (reserve) {
          const totalSupply = BigInt(Math.floor(Number(reserve.totalLiquidity)));
          const totalBorrows = BigInt(Math.floor(Number(reserve.totalBorrows)));
          const utilization =
            totalSupply === 0n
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
            tokenAddress: this.resolveTokenAddress(
              this.normalizeSymbol(config.assetSymbol ?? ""),
              config.chainId
            ),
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
      } catch {
        // fall through to live market universe branch
      }
    }

    if (config.rpcUrl) {
      try {
        await axios.post(config.rpcUrl, {
          jsonrpc: "2.0",
          id: 1,
          method: "eth_blockNumber",
          params: [],
        });
      } catch {
        // ignore
      }
    }

    return this.fetchLivePoolMetrics(config);
  }

  async fetchMarketOpportunity(config: DataIndexerConfig): Promise<{
    timestamp: number;
    sourcePool: PoolMetrics;
    targetPool: PoolMetrics;
    monitoredPools: PoolMetrics[];
    universeSize: number;
    discoveryMode: "dynamic";
  }> {
    const monitoredPools = await this.fetchLiveMarketPools(config.market);
    if (monitoredPools.length < 2) {
      throw new Error("可用真实多链池数量不足，无法构建迁移机会。");
    }

    const sourcePool =
      this.selectPool(monitoredPools, config.sourcePool, "source") ??
      this.selectBaselinePool(monitoredPools);

    const targetPool =
      this.selectPool(
        monitoredPools.filter((pool) => pool.poolId !== sourcePool.poolId),
        config.targetPool,
        "target",
        sourcePool
      ) ?? this.selectOpportunityPool(monitoredPools, sourcePool);

    return {
      timestamp: Date.now(),
      sourcePool,
      targetPool,
      monitoredPools,
      universeSize: monitoredPools.length,
      discoveryMode: "dynamic",
    };
  }

  private async fetchLivePoolMetrics(config: PoolConfig): Promise<PoolMetrics> {
    const monitoredPools = await this.fetchLiveMarketPools({
      enabled: true,
      chainIds:
        config.chainId != null ? [config.chainId] : SUPPORTED_CHAINS.map((chain) => chain.chainId),
      assetSymbols: config.assetSymbol ? [config.assetSymbol] : Object.keys(TOKEN_REGISTRY),
      minTvlUsd: 100_000,
      maxPools: 64,
    });

    const matched = this.selectPool(monitoredPools, config, "source");
    if (!matched) {
      throw new Error("未找到匹配的真实收益池，且不再回退到 mock 数据。");
    }

    return matched;
  }

  private async fetchLiveMarketPools(market: {
    enabled?: boolean;
    chainIds?: number[];
    assetSymbols?: string[];
    minTvlUsd?: number;
    maxPools?: number;
  }): Promise<PoolMetrics[]> {
    const universe = await this.loadYieldUniverse();
    const allowedChains = new Set((market.chainIds ?? []).map((chainId) => Number(chainId)));
    const allowedSymbols = new Set(
      (market.assetSymbols ?? []).map((symbol) => this.normalizeRequestedSymbol(symbol))
    );
    const minTvlUsd = Number(market.minTvlUsd ?? 500_000);
    const maxPools = Number(market.maxPools ?? 24);

    const filtered = universe
      .filter((pool) => {
        const chainId = CHAIN_ID_BY_NAME.get(pool.chain.toLowerCase());
        const normalizedSymbol = this.normalizeExactStableSymbol(pool.symbol);
        const tvlUsd = this.toFiniteNumber(pool.tvlUsd);
        return (
          chainId != null &&
          normalizedSymbol != null &&
          (allowedChains.size === 0 || allowedChains.has(chainId)) &&
          (allowedSymbols.size === 0 || allowedSymbols.has(normalizedSymbol)) &&
          tvlUsd >= minTvlUsd
        );
      })
      .sort((left, right) => this.rankLivePool(right) - this.rankLivePool(left))
      .slice(0, Math.max(maxPools, 8));

    return Promise.all(filtered.map((pool) => this.buildLivePoolMetrics(pool)));
  }

  private async loadYieldUniverse(): Promise<YieldPoolApiItem[]> {
    if (this.universeCache && this.universeCache.expiresAt > Date.now()) {
      return this.universeCache.pools;
    }

    const response = await axios.get<{ data?: YieldPoolApiItem[] }>(
      "https://yields.llama.fi/pools",
      {
        timeout: 45_000,
        headers: { Accept: "application/json" },
      }
    );

    const pools = Array.isArray(response.data?.data) ? response.data.data : [];
    this.universeCache = {
      pools,
      expiresAt: Date.now() + UNIVERSE_CACHE_TTL_MS,
    };

    return pools;
  }

  private async buildLivePoolMetrics(item: YieldPoolApiItem): Promise<PoolMetrics> {
    const chainId = CHAIN_ID_BY_NAME.get(item.chain.toLowerCase());
    if (chainId == null) {
      throw new Error(`不支持的链: ${item.chain}`);
    }

    const normalizedSymbol = this.normalizeExactStableSymbol(item.symbol);
    if (!normalizedSymbol) {
      throw new Error(`不支持的稳定币符号: ${item.symbol}`);
    }
    const tvlUsd = this.toFiniteNumber(item.tvlUsd);
    const nominalApyPct = this.clamp(this.toFiniteNumber(item.apy), -100, 300);
    const baseApyPct = this.clamp(this.toFiniteNumber(item.apyBase), -100, 300);
    const rewardApyPct = this.clamp(this.toFiniteNumber(item.apyReward), 0, 300);
    const realYieldPct = this.clamp(
      baseApyPct > 0 ? baseApyPct : nominalApyPct - rewardApyPct,
      -100,
      300
    );
    const rewardShare = nominalApyPct > 0 ? this.clamp(rewardApyPct / nominalApyPct, 0, 1) : 0;
    const utilization = this.deriveUtilization(tvlUsd, rewardShare, realYieldPct);
    const totalSupply = BigInt(Math.max(1, Math.round(tvlUsd * 1_000_000)));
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

  private async loadProtocolHistory(
    protocol: string,
    chainId: number,
    fallbackTvlUsd: number
  ): Promise<Array<{ timestamp: number; tvlUsd: number }>> {
    const cacheKey = `${protocol}|${chainId}`;
    const cached = this.historyCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const chainName = CHAIN_NAME_BY_ID.get(chainId);
      const response = await axios.get<{
        chainTvls?: Record<string, { tvl?: Array<{ date: number; totalLiquidityUSD: number }> }>;
      }>(`https://api.llama.fi/protocol/${protocol}`, {
        timeout: 30_000,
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
    } catch {
      // ignore and return single-point live TVL below
    }

    const fallback = [{ timestamp: Math.floor(Date.now() / 1000), tvlUsd: fallbackTvlUsd }];
    this.historyCache.set(cacheKey, fallback);
    return fallback;
  }

  private selectPool(
    pools: PoolMetrics[],
    config: PoolWatchConfig,
    role: "source" | "target",
    anchor?: PoolMetrics
  ): PoolMetrics | null {
    const protocol = config.protocol?.trim().toLowerCase();
    const chainId = config.chainId;
    const poolAddress = config.poolAddress?.trim().toLowerCase();
    const normalizedSymbol = config.assetSymbol
      ? this.normalizeRequestedSymbol(config.assetSymbol)
      : anchor?.normalizedSymbol;

    const candidates = pools.filter((pool) => {
      if (protocol && pool.protocol.toLowerCase() !== protocol) return false;
      if (chainId != null && pool.chainId !== chainId) return false;
      if (poolAddress && pool.poolAddress.toLowerCase() !== poolAddress && (pool.poolId ?? "").toLowerCase() !== poolAddress) {
        return false;
      }
      if (normalizedSymbol && pool.normalizedSymbol !== normalizedSymbol) return false;
      if (role === "target" && anchor && pool.poolId === anchor.poolId) return false;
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

  private selectBaselinePool(pools: PoolMetrics[]): PoolMetrics {
    const strictBaseline = [...pools]
      .filter((pool) => this.isStrictBaselinePool(pool))
      .sort((left, right) => this.rankBaselinePool(right) - this.rankBaselinePool(left))[0];

    if (strictBaseline) {
      return strictBaseline;
    }

    const relaxedBaseline = [...pools]
      .filter((pool) => this.isFallbackBaselinePool(pool))
      .sort((left, right) => this.rankBaselinePool(right) - this.rankBaselinePool(left))[0];

    return (
      relaxedBaseline ??
      [...pools]
        .filter((pool) => SUPPORTED_STABLE_SYMBOL_SET.has(pool.normalizedSymbol ?? ""))
        .sort((left, right) => this.rankBaselinePool(right) - this.rankBaselinePool(left))[0]
    );
  }

  private selectOpportunityPool(pools: PoolMetrics[], sourcePool: PoolMetrics): PoolMetrics {
    const rankedCandidates = pools
      .filter(
        (pool) =>
          pool.poolId !== sourcePool.poolId &&
          pool.chainId !== sourcePool.chainId &&
          pool.normalizedSymbol === sourcePool.normalizedSymbol
      )
      .sort((left, right) => this.rankTargetPool(right, sourcePool) - this.rankTargetPool(left, sourcePool));

    const best = rankedCandidates.find((pool) => this.isEligibleTargetPool(pool, sourcePool));

    return best ?? sourcePool;
  }

  private rankBaselinePool(pool: PoolMetrics): number {
    const tvlScore = Math.log10(Math.max(pool.tvlUsdCurrent ?? 1, 1)) * 4;
    const cappedRealYield = Math.min(pool.realYieldApy, BASELINE_REAL_YIELD_SOFT_CAP_APY);
    const healthBonus = pool.health === "稳健" ? 4 : 1.5;
    return tvlScore + cappedRealYield * 120 + healthBonus - (pool.rewardShare ?? 0) * 14;
  }

  private rankTargetPool(pool: PoolMetrics, sourcePool: PoolMetrics): number {
    const yieldDelta = (pool.realYieldApy - sourcePool.realYieldApy) * 100;
    const tvlScore = Math.log10(Math.max(pool.tvlUsdCurrent ?? 1, 1)) * 2;
    return yieldDelta * 4 + tvlScore - (pool.rewardShare ?? 0) * 10 - pool.utilization * 6;
  }

  private rankLivePool(pool: YieldPoolApiItem | PoolMetrics): number {
    const isMetricsPool = "realYieldApy" in pool;
    const tvlUsd = this.toFiniteNumber(isMetricsPool ? pool.tvlUsdCurrent : pool.tvlUsd);
    const nominal = this.toFiniteNumber(isMetricsPool ? pool.nominalApy : pool.apy);
    const rewardShare = isMetricsPool
      ? this.toFiniteNumber(pool.rewardShare)
      : this.deriveRewardShare(pool.apy, pool.apyReward);
    return nominal + Math.log10(Math.max(tvlUsd, 1)) * 2 - rewardShare * 12;
  }

  private deriveRewardShare(apy: unknown, apyReward: unknown): number {
    const nominal = this.toFiniteNumber(apy);
    const reward = this.toFiniteNumber(apyReward);
    return nominal > 0 ? this.clamp(reward / nominal, 0, 1) : 0;
  }

  private deriveUtilization(tvlUsd: number, rewardShare: number, realYieldPct: number): number {
    const tvlComponent = 1 - this.clamp(Math.log10(Math.max(tvlUsd, 1)) / 8, 0.18, 0.82);
    const yieldComponent = this.clamp(realYieldPct / 300, 0, 1) * 0.18;
    return this.clamp(0.24 + rewardShare * 0.36 + tvlComponent * 0.22 + yieldComponent, 0.12, 0.88);
  }

  private deriveHealth(tvlUsd: number, rewardShare: number): "稳健" | "观察" | "高波动" {
    if (tvlUsd >= 10_000_000 && rewardShare <= 0.35) return "稳健";
    if (tvlUsd >= 2_000_000 && rewardShare <= 0.6) return "观察";
    return "高波动";
  }

  private isStrictBaselinePool(pool: PoolMetrics): boolean {
    if (!SUPPORTED_STABLE_SYMBOL_SET.has(pool.normalizedSymbol ?? "")) return false;
    if ((pool.tvlUsdCurrent ?? 0) < MIN_BASELINE_TVL_USD) return false;
    if (pool.health === "高波动") return false;
    if ((pool.rewardShare ?? 0) > MAX_BASELINE_REWARD_SHARE) return false;
    if (pool.realYieldApy > MAX_BASELINE_REAL_YIELD_APY) return false;
    if (
      BASELINE_PROTOCOL_ALLOWLIST.size > 0 &&
      !BASELINE_PROTOCOL_ALLOWLIST.has(pool.protocol.toLowerCase())
    ) {
      return false;
    }
    return Boolean(pool.tokenAddress);
  }

  private isFallbackBaselinePool(pool: PoolMetrics): boolean {
    return (
      Boolean(pool.tokenAddress) &&
      SUPPORTED_STABLE_SYMBOL_SET.has(pool.normalizedSymbol ?? "") &&
      (pool.tvlUsdCurrent ?? 0) >= RELAXED_BASELINE_TVL_USD &&
      pool.health !== "高波动" &&
      (pool.rewardShare ?? 0) <= Math.max(MAX_BASELINE_REWARD_SHARE, 0.5) &&
      pool.realYieldApy <= Math.max(MAX_BASELINE_REAL_YIELD_APY, BASELINE_REAL_YIELD_SOFT_CAP_APY + 0.1)
    );
  }

  private isEligibleTargetPool(pool: PoolMetrics, sourcePool: PoolMetrics): boolean {
    return (
      Boolean(pool.tokenAddress) &&
      pool.poolId !== sourcePool.poolId &&
      pool.chainId !== sourcePool.chainId &&
      pool.normalizedSymbol === sourcePool.normalizedSymbol &&
      pool.realYieldApy > sourcePool.realYieldApy + MIN_TARGET_YIELD_EDGE_APY &&
      (pool.rewardShare ?? 0) <= MAX_TARGET_REWARD_SHARE &&
      pool.health !== "高波动"
    );
  }

  private stripSymbolAnnotations(symbol: string): string {
    return symbol.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  }

  private normalizeRequestedSymbol(symbol: string): string {
    return this.stripSymbolAnnotations(symbol).toUpperCase();
  }

  private normalizeExactStableSymbol(symbol: string): string | null {
    const normalized = this.normalizeRequestedSymbol(symbol);
    return SUPPORTED_STABLE_SYMBOL_SET.has(normalized) ? normalized : null;
  }

  private resolveTokenAddress(symbol: string, chainId: number): string | undefined {
    return TOKEN_REGISTRY[symbol]?.[chainId];
  }

  private buildPoolUrl(poolId: string): string {
    return `${DEFILLAMA_POOL_BASE_URL}/${encodeURIComponent(poolId)}`;
  }

  private toFiniteNumber(value: unknown): number {
    const numberValue = Number(value ?? 0);
    return Number.isFinite(numberValue) ? numberValue : 0;
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
  }
}

