export interface PoolMetrics {
  poolId?: string;
  protocol: string;
  chainId: number;
  poolAddress: string;
  assetSymbol: string;
  normalizedSymbol?: string;
  tokenAddress?: string;
  poolUrl?: string;
  totalBorrows: bigint;
  totalSupply: bigint;
  utilization: number;
  baseApy: number;
  incentiveApy: number;
  realYieldApy: number;
  nominalApy?: number;
  rewardShare?: number;
  tvlUsdCurrent?: number;
  health?: "稳健" | "观察" | "高波动";
  dataSource?: "subgraph" | "llama";
  tvlHistory7d: Array<{ timestamp: number; tvlUsd: number }>;
  emissionRatePerSecond: number;
}

export interface DataIndexerOutput {
  timestamp: number;
  sourcePool: PoolMetrics;
  targetPool: PoolMetrics;
  monitoredPools?: PoolMetrics[];
  universeSize?: number;
  discoveryMode?: "configured" | "dynamic";
}

export interface RebalanceNPVBreakdown {
  sourceApy: number;
  targetApy: number;
  deltaApy: number;
  expectedGrossYieldUsd: number;
  expectedCostsUsd: number;
  safetyFactor: number;
}

export interface RebalanceDecision {
  shouldExecute: boolean;
  reason: string;
  amountUsd: number;
  npv: number;
  breakdown: RebalanceNPVBreakdown;
}

export interface RebalanceInstruction {
  id: string;
  createdAt: number;
  sourceChainId: number;
  targetChainId: number;
  sourceTokenAddress: string;
  targetTokenAddress: string;
  fromAddress: string;
  toContractAddress: string;
  amountWei: bigint;
  slippageBps: number;
  minReceiveAmountWei: bigint;
}

export type ExecutionStatus =
  | "PENDING_QUOTE"
  | "QUOTE_RECEIVED"
  | "SIGNED"
  | "BROADCASTED"
  | "PENDING"
  | "COMPLETED"
  | "PARTIAL"
  | "REFUNDED"
  | "FAILED";

export interface ExecutionResult {
  instructionId: string;
  status: ExecutionStatus;
  txHash?: string;
  details?: string;
}

export interface LifiQuote {
  id: string;
  /** 可选：桥/路线名称，用于多维路由博弈 */
  routeName?: string;
  estimate: {
    fromAmount: string;
    toAmountMin: string;
    toAmount: string;
    feeCosts: Array<{ name?: string; amountUSD: string }>;
    gasCosts: Array<{ amountUSD: string }>;
    /** 可选：预估跨链耗时（秒），用于抢头矿模式 */
    estimatedTransferTimeSeconds?: number;
  };
}

/** 目标池模式：抢头矿（优先速度） vs 成本摊销（优先费用） */
export type PoolMode = "headMining" | "costAveraging";

export interface AgentContext {
  env: NodeJS.ProcessEnv;
}

/** DeFiLlama 收益池条目（来自 yields.llama.fi/pools） */
export interface DefiLlamaPool {
  pool: string;
  chain: string;
  project: string;
  symbol: string;
  tvlUsd?: number;
  apy?: number;
  apyBase?: number;
  apyReward?: number;
  volumeUsd1d?: number;
  volumeUsd7d?: number;
}

/** 协议 TVL 快照（用于计算资金流动） */
export interface ProtocolTvlSnapshot {
  protocol: string;
  chain: string;
  tvlUsd: number;
  timestamp: number;
}

/** 检测到的跨池/跨协议资金流动对：A 池流入 + B 池流出（或反之），量相近、时间相近 */
export interface CrossPoolFlowPair {
  timestamp: number;
  inflow: { protocol: string; chain: string; deltaUsd: number };
  outflow: { protocol: string; chain: string; deltaUsd: number };
  amountUsd: number;
  description: string;
}
