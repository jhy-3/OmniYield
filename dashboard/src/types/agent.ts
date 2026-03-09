export type AgentStatusState =
  | "syncing"
  | "monitoring"
  | "standby"
  | "quoting"
  | "ready"
  | "warning"
  | "error";

export interface AgentStatusItem {
  id: string;
  label: string;
  status: AgentStatusState;
  detail: string;
}

export interface TerminalLogItem {
  id: string;
  role: string;
  title: string;
  summary: string;
  details: string[];
  metrics?: Array<{
    label: string;
    value: string;
  }>;
  status?: "info" | "success" | "warning" | "error";
  color: string;
  ts: string;
}

export interface MonitoredPool {
  id: string;
  pool: string;
  protocol: string;
  chain: string;
  chainId: number;
  symbol: string;
  normalizedSymbol: string;
  tokenAddress?: string;
  poolUrl: string;
  tvlUsd: number;
  nominalApy: number;
  baseApy: number;
  rewardApy: number;
  realYieldApy: number;
  rewardShare: number;
  health: "Stable" | "Watch" | "High Volatility";
  actionability: "Actionable" | "Monitor Only";
}

export interface McpStreamStatus {
  mode: "connected" | "fallback" | "error";
  detail: string;
  supportedChainCount: number;
  chainPreview: string[];
}

export interface InvestmentRecommendation {
  sourcePool: MonitoredPool;
  targetPool: MonitoredPool | null;
  actionable: boolean;
  yieldDeltaApy: number;
  summary: string;
  rationale: string[];
}

export interface MarketAnalysis {
  generatedAt: string;
  provider: "rightcodes" | "heuristic";
  model: string;
  actionable: boolean;
  summary: string;
  strategy: string;
  rationale: string[];
}

export interface MonitorSnapshot {
  generatedAt: string;
  universeSize: number;
  currentPool: MonitoredPool | null;
  spotlightPools: MonitoredPool[];
  recommendation: InvestmentRecommendation | null;
  analysis: MarketAnalysis | null;
  agents: AgentStatusItem[];
  terminalLogs: TerminalLogItem[];
  mcp: McpStreamStatus;
}

export interface RoutePreview {
  id: string;
  bridgeName: string;
  routeName: string;
  fromChain: string;
  toChain: string;
  fromToken: string;
  toToken: string;
  fromAmount: string;
  toAmountMin: string;
  gasUsd: number;
  feeUsd: number;
  totalCostUsd: number;
  effectiveCostUsd: number;
  timePenaltyUsd: number;
  estimatedMinutes: number | null;
  breakEvenDays: number | null;
  netAfter7DaysUsd: number | null;
  netAfter30DaysUsd: number | null;
  rankingScore: number;
  rankingReason: string;
  approvalAddress?: string | null;
  stepCount: number;
  tags: string[];
  transactionReady: boolean;
}

export interface BreakEvenPreview {
  amountUsd: number;
  sourceRealYieldApy: number;
  targetRealYieldApy: number;
  deltaApy: number;
  annualizedNetYieldUsd: number;
  dailyNetYieldUsd: number;
  estimatedCostsUsd: number;
  breakEvenDays: number | null;
  netAfter7DaysUsd: number;
  netAfter30DaysUsd: number;
}

export interface ReadinessCheck {
  walletAddress: string;
  sourceTokenSymbol: string;
  nativeTokenSymbol: string;
  requiredSourceAmount: string;
  sourceBalance: string;
  sourceBalanceReady: boolean;
  requiredAllowance: string | null;
  allowance: string | null;
  allowanceReady: boolean;
  nativeBalance: string;
  recommendedGasAmount: string | null;
  recommendedGasUsd: number | null;
  gasReady: boolean;
  overallReady: boolean;
  messages: string[];
}

export interface ZapPreview {
  mode: "configured" | "bridge-only" | "unavailable";
  template: "yearn-v3" | "aave-v3" | null;
  transactionReady: boolean;
  targetContractAddress: string | null;
  targetTokenAddress: string | null;
  receiverAddress: string | null;
  targetCallDataPreview: string | null;
  targetGasLimit: string | null;
  approvalAddress: string | null;
  callCount: number;
  includedStepTools: string[];
  toAmountMin: string | null;
  totalCostUsd: number | null;
  summary: string;
  reason: string | null;
}

export interface ExecuteResponse {
  generatedAt: string;
  stage: "standby" | "quoting" | "ready" | "skipped" | "error";
  message: string;
  recommendation: InvestmentRecommendation | null;
  route: RoutePreview | null;
  routes: RoutePreview[];
  breakEven: BreakEvenPreview | null;
  readiness: ReadinessCheck | null;
  zapPreview: ZapPreview | null;
  terminalLogs: TerminalLogItem[];
}
