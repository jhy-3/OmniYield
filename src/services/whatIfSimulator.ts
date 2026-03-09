import { LifiService } from "./lifi";
import { SUPPORTED_CHAINS } from "../chains";

const SIMULATOR_AMOUNTS_USD = [1_000, 10_000, 100_000];
const DECIMALS = 6;

export interface WhatIfPoint {
  amountUsd: number;
  toChainId: number;
  toChainName: string;
  totalCostUsd: number;
  feeUsd: number;
  gasUsd: number;
}

/**
 * What-If 摩擦力热力图模拟：向各 L2 模拟不同量级订单，探测滑点与流动性承载力
 * 结果可反哺量化风控官，实现动态风控
 */
export class WhatIfSimulator {
  private readonly lifi: LifiService;
  private readonly fromChainId: number;
  private readonly fromTokenAddress: string;
  private readonly toTokenAddress: string;
  private readonly fromAddress: string;

  constructor(params: {
    fromChainId: number;
    fromTokenAddress: string;
    toTokenAddress: string;
    fromAddress: string;
  }) {
    this.lifi = new LifiService();
    this.fromChainId = params.fromChainId;
    this.fromTokenAddress = params.fromTokenAddress;
    this.toTokenAddress = params.toTokenAddress;
    this.fromAddress = params.fromAddress;
  }

  async run(): Promise<WhatIfPoint[]> {
    const results: WhatIfPoint[] = [];
    const targetChains = SUPPORTED_CHAINS.filter(
      (c) => c.chainId !== this.fromChainId && c.chainId !== 1151111081099710
    ).slice(0, 4);

    for (const amountUsd of SIMULATOR_AMOUNTS_USD) {
      const amountWei = BigInt(Math.floor(amountUsd)) * 10n ** BigInt(DECIMALS);
      for (const chain of targetChains) {
        try {
          const routes = await this.lifi.getQuotesWithAlternatives({
            fromChainId: this.fromChainId,
            toChainId: chain.chainId,
            fromTokenAddress: this.fromTokenAddress,
            toTokenAddress: this.toTokenAddress,
            fromAmount: amountWei.toString(),
            fromAddress: this.fromAddress,
            toAddress: this.fromAddress,
            slippageBps: 10,
          });
          const q = routes[0];
          if (q?.estimate) {
            const fee = (q.estimate.feeCosts ?? []).reduce(
              (a, f) => a + Number(f.amountUSD || 0),
              0
            );
            const gas = (q.estimate.gasCosts ?? []).reduce(
              (a, g) => a + Number(g.amountUSD || 0),
              0
            );
            results.push({
              amountUsd,
              toChainId: chain.chainId,
              toChainName: chain.name,
              totalCostUsd: fee + gas,
              feeUsd: fee,
              gasUsd: gas,
            });
          }
        } catch {
          // 忽略单次失败，继续其他探测
        }
      }
    }
    return results;
  }

  /** 输出热力图风格日志 */
  static formatHeatmap(points: WhatIfPoint[]): string[] {
    const lines: string[] = ["What-If 摩擦力热力图 (费用 USD):"];
    const amounts = [...new Set(points.map((p) => p.amountUsd))].sort(
      (a, b) => a - b
    );
    const chains = [...new Set(points.map((p) => p.toChainName))];
    lines.push(
      `  ${"量级".padEnd(12)} | ${chains.map((c) => c.padEnd(10)).join(" | ")}`
    );
    lines.push("  " + "-".repeat(12 + chains.length * 14));
    for (const amt of amounts) {
      const row = points
        .filter((p) => p.amountUsd === amt)
        .sort((a, b) => chains.indexOf(a.toChainName) - chains.indexOf(b.toChainName))
        .map((p) => p.totalCostUsd.toFixed(2).padEnd(10))
        .join(" | ");
      lines.push(`  $${amt.toLocaleString().padEnd(10)} | ${row}`);
    }
    return lines;
  }
}
