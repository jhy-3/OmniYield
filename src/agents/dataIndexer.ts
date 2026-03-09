import { OnchainDataService } from "../services/onchainData";
import { DataIndexerOutput } from "../types";

export interface PoolWatchConfig {
  protocol?: string;
  chainId?: number;
  poolAddress?: string;
  assetSymbol?: string;
  subgraphUrl?: string;
  rpcUrl?: string;
}

export interface MarketUniverseConfig {
  enabled: boolean;
  chainIds: number[];
  assetSymbols: string[];
  minTvlUsd: number;
  maxPools: number;
}

export interface DataIndexerConfig {
  sourcePool: PoolWatchConfig;
  targetPool: PoolWatchConfig;
  market: MarketUniverseConfig;
}

export class DataIndexerAgent {
  private readonly service: OnchainDataService;
  private readonly config: DataIndexerConfig;

  constructor(config: DataIndexerConfig) {
    this.config = config;
    this.service = new OnchainDataService();
  }

  async run(): Promise<DataIndexerOutput> {
    if (this.config.market.enabled) {
      return this.service.fetchMarketOpportunity(this.config);
    }

    const [sourcePool, targetPool] = await Promise.all([
      this.service.fetchPoolMetrics(this.config.sourcePool),
      this.service.fetchPoolMetrics(this.config.targetPool),
    ]);

    return {
      timestamp: Date.now(),
      sourcePool,
      targetPool,
      monitoredPools: [sourcePool, targetPool],
      universeSize: 2,
      discoveryMode: "configured",
    };
  }
}

