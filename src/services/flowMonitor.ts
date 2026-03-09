import { config } from "../config";
import {
  buildProtocolTvlSnapshot,
  fetchYieldPools,
} from "./defillama";
import type {
  ProtocolTvlSnapshot,
  CrossPoolFlowPair,
  DefiLlamaPool,
} from "../types";
import { SUPPORTED_CHAINS } from "../chains";

/** 按 (protocol, chain) 聚合的 TVL 快照键 */
function key(s: ProtocolTvlSnapshot): string {
  return `${s.protocol}|${s.chain}`;
}

/** 仅保留支持链上的快照 */
function filterSupportedChains(snapshots: ProtocolTvlSnapshot[]): ProtocolTvlSnapshot[] {
  const supportedSet = new Set(
    SUPPORTED_CHAINS.map((c) => c.llamaName.toLowerCase())
  );
  return snapshots.filter((s) =>
    supportedSet.has(s.chain.toLowerCase())
  );
}

/**
 * 持续监控 DeFiLlama 协议 TVL，检测跨池/跨协议资金流动对：
 * 同一时间窗口内，A 池流入（+delta）、B 池流出（-delta），金额相近
 */
export class FlowMonitor {
  private lastSnapshot: Map<string, { tvlUsd: number; timestamp: number }> =
    new Map();
  private lastSnapshotTime = 0;

  /** 拉取当前 TVL 快照并与上次比较，返回检测到的流动对 */
  async tick(): Promise<CrossPoolFlowPair[]> {
    const cfg = config.defillama;
    const now = Date.now();
    const snapshot = filterSupportedChains(
      await buildProtocolTvlSnapshot()
    );

    const prev = this.lastSnapshot;
    const pairs: CrossPoolFlowPair[] = [];

    const deltas: Array<{
      key: string;
      protocol: string;
      chain: string;
      deltaUsd: number;
      timestamp: number;
    }> = [];

    for (const s of snapshot) {
      const k = key(s);
      const prevEntry = prev.get(k);
      const deltaUsd = prevEntry
        ? s.tvlUsd - prevEntry.tvlUsd
        : 0;
      this.lastSnapshot.set(k, { tvlUsd: s.tvlUsd, timestamp: now });
      if (Math.abs(deltaUsd) < 1) continue;
      deltas.push({
        key: k,
        protocol: s.protocol,
        chain: s.chain,
        deltaUsd,
        timestamp: now,
      });
    }

    this.lastSnapshotTime = now;

    const inflows = deltas.filter((d) => d.deltaUsd > 0);
    const outflows = deltas.filter((d) => d.deltaUsd < 0);
    const tol = cfg.volumeToleranceRatio;
    const minUsd = cfg.minTransferUsd;

    for (const inD of inflows) {
      const inAbs = Math.abs(inD.deltaUsd);
      if (inAbs < minUsd) continue;
      for (const outD of outflows) {
        const outAbs = Math.abs(outD.deltaUsd);
        if (outAbs < minUsd) continue;
        const ratio = inAbs / outAbs;
        if (ratio >= 1 - tol && ratio <= 1 + tol) {
          const amountUsd = (inAbs + outAbs) / 2;
          pairs.push({
            timestamp: now,
            inflow: {
              protocol: inD.protocol,
              chain: inD.chain,
              deltaUsd: inD.deltaUsd,
            },
            outflow: {
              protocol: outD.protocol,
              chain: outD.chain,
              deltaUsd: outD.deltaUsd,
            },
            amountUsd,
            description: `Flow: ${outD.protocol} (${outD.chain}) → ${inD.protocol} (${inD.chain}) ~$${amountUsd.toLocaleString()}`,
          });
        }
      }
    }

    return pairs;
  }

  getLastSnapshotTime(): number {
    return this.lastSnapshotTime;
  }
}

/** 获取支持链上的 DeFiLlama 收益池（用于展示/筛选） */
export async function getSupportedChainsYieldPools(): Promise<
  DefiLlamaPool[]
> {
  const all: DefiLlamaPool[] = [];
  const chains = SUPPORTED_CHAINS.map((c) => c.llamaName);
  for (const chain of chains) {
    try {
      const pools = await fetchYieldPools({ chain });
      all.push(...pools.filter((p) => (p.tvlUsd ?? 0) > 0));
    } catch (e) {
      console.warn("[FlowMonitor] fetchYieldPools failed for", chain, e);
    }
  }
  return all;
}
