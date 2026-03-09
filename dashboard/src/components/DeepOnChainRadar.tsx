"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Radar, Search, Shield, TrendingUp } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { formatCompactUsd } from "@/lib/format";
import type { InvestmentRecommendation, MarketAnalysis, MonitoredPool } from "@/types/agent";

interface DeepOnChainRadarProps {
  currentPool: MonitoredPool | null;
  spotlightPools: MonitoredPool[];
  recommendation: InvestmentRecommendation | null;
  analysis: MarketAnalysis | null;
  isLoading?: boolean;
}

export function DeepOnChainRadar({
  currentPool,
  spotlightPools,
  recommendation,
  analysis,
  isLoading = false,
}: DeepOnChainRadarProps) {
  const pageSize = 6;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [page, setPage] = useState(() => {
    const raw = Number(searchParams.get("page") ?? "0");
    return Number.isFinite(raw) && raw >= 0 ? raw : 0;
  });
  const [chainFilter, setChainFilter] = useState(searchParams.get("chain") ?? "all");
  const [symbolFilter, setSymbolFilter] = useState(searchParams.get("symbol") ?? "all");
  const [protocolQuery, setProtocolQuery] = useState(searchParams.get("q") ?? "");
  const deferredProtocolQuery = useDeferredValue(protocolQuery);

  const replaceUrlState = (nextState: {
    page?: number;
    chain?: string;
    symbol?: string;
    q?: string;
  }) => {
    const params = new URLSearchParams(searchParams.toString());
    const nextPage = nextState.page ?? page;
    const nextChain = nextState.chain ?? chainFilter;
    const nextSymbol = nextState.symbol ?? symbolFilter;
    const nextQuery = nextState.q ?? protocolQuery;

    if (nextPage > 0) params.set("page", String(nextPage));
    else params.delete("page");
    if (nextChain !== "all") params.set("chain", nextChain);
    else params.delete("chain");
    if (nextSymbol !== "all") params.set("symbol", nextSymbol);
    else params.delete("symbol");
    if (nextQuery.trim()) params.set("q", nextQuery.trim());
    else params.delete("q");

    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  useEffect(() => {
    const nextPage = Number(searchParams.get("page") ?? "0");
    const normalizedPage = Number.isFinite(nextPage) && nextPage >= 0 ? nextPage : 0;
    const nextChain = searchParams.get("chain") ?? "all";
    const nextSymbol = searchParams.get("symbol") ?? "all";
    const nextQuery = searchParams.get("q") ?? "";

    if (normalizedPage !== page) setPage(normalizedPage);
    if (nextChain !== chainFilter) setChainFilter(nextChain);
    if (nextSymbol !== symbolFilter) setSymbolFilter(nextSymbol);
    if (nextQuery !== protocolQuery) setProtocolQuery(nextQuery);
  }, [searchParams, page, chainFilter, symbolFilter, protocolQuery]);

  const chainOptions = useMemo(
    () => ["all", ...Array.from(new Set(spotlightPools.map((pool) => pool.chain))).sort()],
    [spotlightPools]
  );

  const symbolOptions = useMemo(
    () => ["all", ...Array.from(new Set(spotlightPools.map((pool) => pool.normalizedSymbol))).sort()],
    [spotlightPools]
  );

  const filteredPools = useMemo(() => {
    const normalizedQuery = deferredProtocolQuery.trim().toLowerCase();
    return spotlightPools.filter((pool) => {
      if (chainFilter !== "all" && pool.chain !== chainFilter) return false;
      if (symbolFilter !== "all" && pool.normalizedSymbol !== symbolFilter) return false;
      if (normalizedQuery && !pool.protocol.toLowerCase().includes(normalizedQuery)) return false;
      return true;
    });
  }, [chainFilter, deferredProtocolQuery, spotlightPools, symbolFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPools.length / pageSize));

  useEffect(() => {
    if (filteredPools.length <= pageSize) {
      setPage(0);
      return;
    }

    const timer = window.setInterval(() => {
      setPage((current) => (current + 1) % totalPages);
    }, 7000);

    return () => window.clearInterval(timer);
  }, [filteredPools.length, pageSize, totalPages]);

  useEffect(() => {
    if (page > totalPages - 1) {
      setPage(0);
    }
  }, [page, totalPages]);

  const visiblePools = useMemo(() => {
    const startIndex = page * pageSize;
    return filteredPools.slice(startIndex, startIndex + pageSize);
  }, [filteredPools, page, pageSize]);

  const renderRationaleSections = (items: string[]) => (
    <div className="mt-2 space-y-2 border-t border-white/5 pt-2 text-zinc-300">
      {items.map((item) => {
        const match = item.match(/^([^:：]+)[:：]\s*(.*)$/);
        const label = match ? match[1] : null;
        const content = match ? match[2] : item;

        return (
          <div key={item} className="rounded-lg border border-white/8 bg-black/15 px-3 py-2">
            {label ? (
              <>
                <div className="text-[11px] uppercase tracking-wider text-zinc-500">{label}</div>
                <div className="mt-1 text-sm text-zinc-200">{content}</div>
              </>
            ) : (
              <div className="text-sm text-zinc-200">{content}</div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <motion.section
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.5 }}
      className="flex flex-col gap-4"
    >
      <div className="flex items-center gap-2">
        <Radar className="h-5 w-5 text-emerald-400" />
        <h2 className="font-mono text-sm font-semibold uppercase tracking-wider text-zinc-300">
          Liquidity Monitoring & Risk Review
        </h2>
      </div>

      <div className="flex flex-col gap-4">
        <GlassCard title="Current Baseline Pool">
          {currentPool ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm text-zinc-300">
                    {currentPool.chain} {currentPool.protocol} {currentPool.symbol}
                  </div>
                  <div className="mt-1 text-xs text-zinc-500">
                    Real-yield snapshot with MCP-powered live updates
                  </div>
                </div>
                <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-300">
                  {currentPool.actionability}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <Metric
                  label="Real Yield"
                  value={`${currentPool.realYieldApy.toFixed(2)}%`}
                  accent="text-emerald-400"
                />
                <Metric
                  label="TVL"
                  value={formatCompactUsd(currentPool.tvlUsd)}
                  accent="text-cyan-400"
                />
                <Metric
                  label="Nominal APY"
                  value={`${currentPool.nominalApy.toFixed(2)}%`}
                  accent="text-amber-400"
                />
                <Metric
                  label="Reward Dependency"
                  value={`${(currentPool.rewardShare * 100).toFixed(0)}%`}
                  accent="text-zinc-300"
                />
              </div>

              <span className="inline-block rounded bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-400/90">
                {currentPool.health}
              </span>
              <Link
                href={currentPool.poolUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex text-xs text-cyan-400 transition hover:text-cyan-300"
              >
                Open pool details
              </Link>
            </div>
          ) : (
            <EmptyState text={isLoading ? "Loading live cross-chain yield pools..." : "No baseline pool is currently available."} />
          )}
        </GlassCard>

        <GlassCard title="Cross-Chain Opportunity Pools">
          <div className="space-y-3">
            {spotlightPools.length > 0 ? (
              <>
                <div className="grid gap-3 md:grid-cols-[1fr_1fr_1.4fr]">
                  <label className="space-y-1">
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500">Filter by chain</span>
                    <select
                      value={chainFilter}
                      onChange={(event) => {
                        const nextValue = event.target.value;
                        setChainFilter(nextValue);
                        setPage(0);
                        replaceUrlState({ chain: nextValue, page: 0 });
                      }}
                      className="w-full rounded-lg border border-white/10 bg-zinc-950/80 px-3 py-2 text-sm text-zinc-200 outline-none transition focus:border-cyan-400/50"
                    >
                      {chainOptions.map((option) => (
                        <option key={option} value={option}>
                          {option === "all" ? "All chains" : option}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500">Filter by stablecoin</span>
                    <select
                      value={symbolFilter}
                      onChange={(event) => {
                        const nextValue = event.target.value;
                        setSymbolFilter(nextValue);
                        setPage(0);
                        replaceUrlState({ symbol: nextValue, page: 0 });
                      }}
                      className="w-full rounded-lg border border-white/10 bg-zinc-950/80 px-3 py-2 text-sm text-zinc-200 outline-none transition focus:border-cyan-400/50"
                    >
                      {symbolOptions.map((option) => (
                        <option key={option} value={option}>
                          {option === "all" ? "All stablecoins" : option}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500">Search protocol</span>
                    <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-zinc-950/80 px-3 py-2 text-sm text-zinc-200 focus-within:border-cyan-400/50">
                      <Search className="h-4 w-4 text-zinc-500" />
                      <input
                        value={protocolQuery}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setProtocolQuery(nextValue);
                          setPage(0);
                          replaceUrlState({ q: nextValue, page: 0 });
                        }}
                        placeholder="e.g. yearn, curve, aave"
                        className="w-full bg-transparent outline-none placeholder:text-zinc-500"
                      />
                    </div>
                  </label>
                </div>

                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>
                    Showing {filteredPools.length === 0 ? 0 : Math.min(page * pageSize + 1, filteredPools.length)}-
                    {Math.min((page + 1) * pageSize, filteredPools.length)} / {filteredPools.length}
                  </span>
                  {totalPages > 1 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const nextPage = (page - 1 + totalPages) % totalPages;
                          setPage(nextPage);
                          replaceUrlState({ page: nextPage });
                        }}
                        className="rounded-md border border-white/10 p-1 text-zinc-400 transition hover:border-cyan-400/40 hover:text-cyan-300"
                        aria-label="Previous opportunity page"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="font-mono">
                        {page + 1}/{totalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextPage = (page + 1) % totalPages;
                          setPage(nextPage);
                          replaceUrlState({ page: nextPage });
                        }}
                        className="rounded-md border border-white/10 p-1 text-zinc-400 transition hover:border-cyan-400/40 hover:text-cyan-300"
                        aria-label="Next opportunity page"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={`spotlight-page-${page}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.25 }}
                    className="space-y-3"
                  >
                    {visiblePools.length > 0 ? visiblePools.map((pool) => (
                      <Link
                        key={pool.id}
                        href={pool.poolUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="block rounded-lg border border-white/5 bg-zinc-900/60 p-3 transition hover:border-cyan-400/40 hover:bg-zinc-900/80"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-sm text-zinc-200">
                              {pool.chain} {pool.protocol} {pool.symbol}
                            </div>
                            <div className="mt-1 text-xs text-zinc-500">
                              TVL {formatCompactUsd(pool.tvlUsd)} · {pool.actionability} · Click to inspect details
                            </div>
                          </div>
                          <span className="rounded bg-violet-500/15 px-2 py-0.5 text-xs text-violet-300">
                            {pool.health}
                          </span>
                        </div>

                        <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-xs">
                          <div className="rounded bg-black/30 px-2 py-1 text-emerald-400">
                            Real {pool.realYieldApy.toFixed(2)}%
                          </div>
                          <div className="rounded bg-black/30 px-2 py-1 text-amber-400">
                            Nominal {pool.nominalApy.toFixed(2)}%
                          </div>
                          <div className="rounded bg-black/30 px-2 py-1 text-zinc-300">
                            Rewards {(pool.rewardShare * 100).toFixed(0)}%
                          </div>
                        </div>
                      </Link>
                    )) : <EmptyState text="No opportunity pools match the current filters." />}
                  </motion.div>
                </AnimatePresence>
              </>
            ) : (
              <EmptyState text={isLoading ? "Expanding the cross-chain pool scan..." : "No candidate pools available."} />
            )}
          </div>
        </GlassCard>

        <GlassCard title="Live Investment Recommendation">
          <div className="space-y-3">
            {analysis && (
              <div className="rounded-lg border border-fuchsia-400/20 bg-fuchsia-500/10 p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <div className="font-mono text-fuchsia-200">Agent Periodic Analysis</div>
                  <span className="rounded bg-black/20 px-2 py-0.5 text-[11px] text-fuchsia-100/80">
                    {analysis.provider === "rightcodes" ? analysis.model : "rule fallback"}
                  </span>
                </div>
                <div className="mt-2 text-zinc-200">{analysis.summary}</div>
                <div className="mt-2 text-amber-300">Strategy: {analysis.strategy}</div>
                {renderRationaleSections(analysis.rationale)}
              </div>
            )}

            {recommendation ? (
              <>
                <div className="rounded-lg bg-zinc-900/60 p-3 font-mono text-sm">
                  <div className="text-amber-400">{recommendation.summary}</div>
                  {renderRationaleSections(recommendation.rationale)}
                </div>

                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-emerald-400" />
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2.5 py-1 text-xs font-medium text-emerald-400">
                    <TrendingUp className="h-3 w-3" />
                    {recommendation.actionable
                      ? `Real yield edge ${recommendation.yieldDeltaApy.toFixed(2)}%`
                      : "Keep monitoring, no execution yet"}
                  </span>
                </div>
              </>
            ) : (
              <EmptyState text={isLoading ? "Generating quantitative guidance..." : "No recommendation generated yet."} />
            )}
          </div>
        </GlassCard>
      </div>
    </motion.section>
  );
}

function GlassCard({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      whileHover={{ scale: 1.01 }}
      className="rounded-xl border border-white/10 bg-white/5 p-4 backdrop-blur-md"
    >
      {title && (
        <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-500">
          {title}
        </h3>
      )}
      {children}
    </motion.div>
  );
}

function Metric({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div className="rounded-lg bg-zinc-900/60 p-3">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`mt-1 font-mono text-sm ${accent}`}>{value}</div>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="text-sm text-zinc-500">{text}</div>;
}
