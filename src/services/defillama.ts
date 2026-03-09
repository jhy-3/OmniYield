import axios from "axios";
import { config } from "../config";
import type { DefiLlamaPool, ProtocolTvlSnapshot } from "../types";

const api = axios.create({
  timeout: 30_000,
  headers: { Accept: "application/json" },
});

export interface ProtocolSummary {
  name: string;
  tvl: number;
  chains: string[];
  change_1d?: number;
  change_7d?: number;
}

export interface ChainTvlItem {
  name: string;
  chainId?: number;
  tvl: number;
  tokenSymbol?: string;
}

/**
 * 从 DeFiLlama 获取协议列表（含 TVL、按链分布）
 * 使用免费 API: api.llama.fi
 */
export async function fetchProtocols(): Promise<ProtocolSummary[]> {
  const base = config.defillama.apiBase.replace(/\/$/, "");
  const res = await api.get<ProtocolSummary[]>(`${base}/api/protocols`);
  if (!Array.isArray(res.data)) return [];
  return res.data;
}

/**
 * 获取各链当前 TVL（免费 API）
 */
export async function fetchChainsTvl(): Promise<ChainTvlItem[]> {
  const base = config.defillama.apiBase.replace(/\/$/, "");
  const res = await api.get<ChainTvlItem[]>(`${base}/api/v2/chains`);
  if (!Array.isArray(res.data)) return [];
  return res.data;
}

/**
 * 获取单协议详情（含按链 TVL），用于计算流动
 */
export async function fetchProtocolTvl(protocolSlug: string): Promise<{
  name: string;
  currentChainTvls?: Record<string, number>;
  chainTvls?: Record<string, { tvl: Array<{ date: number; totalLiquidityUSD: number }> }>;
}> {
  const base = config.defillama.apiBase.replace(/\/$/, "");
  const res = await api.get(`${base}/api/protocol/${protocolSlug}`);
  return res.data;
}

/**
 * 从 DeFiLlama Yields 获取收益池列表（免费：yields.llama.fi）
 * 可选按链、按项目过滤
 */
export async function fetchYieldPools(options?: {
  chain?: string;
  project?: string;
}): Promise<DefiLlamaPool[]> {
  const base = config.defillama.yieldsBase.replace(/\/$/, "");
  const params: Record<string, string> = {};
  if (options?.chain) params.chain = options.chain;
  if (options?.project) params.project = options.project;
  const res = await api.get<{ data?: DefiLlamaPool[] }>(`${base}/pools`, {
    params,
  });
  const data = res.data?.data ?? res.data;
  if (!Array.isArray(data)) return [];
  return data;
}

/**
 * 从 Yields 池数据按 (project, chain) 聚合为协议×链 TVL 快照
 */
export async function buildProtocolTvlSnapshotFromYields(): Promise<
  ProtocolTvlSnapshot[]
> {
  const base = config.defillama.yieldsBase.replace(/\/$/, "");
  const res = await api.get<{ data?: DefiLlamaPool[] }>(`${base}/pools`, {
    timeout: 45_000,
  });
  const data = res.data?.data ?? res.data;
  const pools: DefiLlamaPool[] = Array.isArray(data) ? data : [];
  const now = Date.now();
  const agg = new Map<string, number>();
  for (const p of pools) {
    const chain = p.chain ?? "";
    const protocol = p.project ?? "unknown";
    const tvl = Number(p.tvlUsd ?? 0);
    if (!chain || !Number.isFinite(tvl) || tvl <= 0) continue;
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
export async function buildProtocolTvlSnapshot(): Promise<
  ProtocolTvlSnapshot[]
> {
  const now = Date.now();
  try {
    const protocols = await fetchProtocols();
    if (protocols.length > 0) {
      const snapshot: ProtocolTvlSnapshot[] = [];
      for (const p of protocols) {
        if (!p.chains || !Array.isArray(p.chains)) continue;
        const chainTvls = (p as any).chainTvls as Record<string, number> | undefined;
        if (chainTvls && typeof chainTvls === "object") {
          for (const [chain, tvl] of Object.entries(chainTvls)) {
            const num = typeof tvl === "number" ? tvl : Number((tvl as any)?.tvl ?? 0);
            if (Number.isFinite(num) && num > 0) {
              snapshot.push({
                protocol: p.name,
                chain: String(chain),
                tvlUsd: num,
                timestamp: now,
              });
            }
          }
        } else {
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
  } catch (_) {
    // api.llama.fi 可能 404，回退到 yields
  }
  return buildProtocolTvlSnapshotFromYields();
}
