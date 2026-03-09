"use client";

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Gauge,
  Layers3,
  Loader2,
  ShieldCheck,
  Wallet,
  Zap,
} from "lucide-react";
import { motion } from "framer-motion";
import type { ExecuteResponse, InvestmentRecommendation } from "@/types/agent";

const STEPS = ["Monitoring", "Quoting", "Route Ready", "Wallet Sign"] as const;

interface ExecutionZapPanelProps {
  recommendation: InvestmentRecommendation | null;
  execution: ExecuteResponse | null;
  onInitZap: () => void;
  isExecuting?: boolean;
}

export function ExecutionZapPanel({
  recommendation,
  execution,
  onInitZap,
  isExecuting = false,
}: ExecutionZapPanelProps) {
  const route = execution?.route;
  const routes = execution?.routes ?? [];
  const breakEven = execution?.breakEven;
  const readiness = execution?.readiness;
  const zapPreview = execution?.zapPreview;
  const stage = execution?.stage ?? "standby";
  const currentStepIndex =
    stage === "ready" ? 2 : stage === "quoting" || isExecuting ? 1 : 0;

  return (
    <motion.section
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.5, delay: 0.2 }}
      className="flex flex-col gap-4"
    >
      <div className="flex items-center gap-2">
        <Zap className="h-5 w-5 text-amber-400" />
        <h2 className="font-mono text-sm font-semibold uppercase tracking-wider text-zinc-300">
          Execution Sandbox & Status Tracking
        </h2>
      </div>

      <div className="space-y-4">
        <motion.div
          whileHover={{ scale: 1.01 }}
          className="overflow-hidden rounded-2xl border border-cyan-400/15 bg-[radial-gradient(circle_at_top_left,rgba(34,211,238,0.12),transparent_40%),linear-gradient(180deg,rgba(15,23,42,0.92),rgba(9,9,11,0.92))] p-4 backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-[0.24em] text-cyan-300/70">Yield Ops Console</div>
              <h3 className="mt-2 font-mono text-sm font-semibold uppercase tracking-wider text-zinc-100">
                LI.FI Multi-Route Yield Console
              </h3>
            </div>
            <div className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-[11px] text-zinc-300">
              {readiness?.overallReady ? "Ready To Sign" : "Preview Mode"}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 font-mono text-sm">
            <span className="rounded-xl bg-violet-500/20 px-3 py-2 text-violet-200">
              {recommendation?.sourcePool.chain ?? "Monitoring"}
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-zinc-500" />
            <span className="rounded-xl bg-cyan-500/20 px-3 py-2 text-cyan-200">
              {route?.bridgeName ?? "LI.FI MCP"}
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-zinc-500" />
            <span className="rounded-xl bg-emerald-500/20 px-3 py-2 text-emerald-200">
              {recommendation?.targetPool?.chain ?? "Standby"}
            </span>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <MetricCard label="Primary route cost" value={route ? `$${route.totalCostUsd.toFixed(2)}` : "--"} accent="text-amber-300" />
            <MetricCard label="Estimated arrival" value={route?.estimatedMinutes ? `${route.estimatedMinutes} min` : "Awaiting quote"} accent="text-cyan-300" />
            <MetricCard
              label="Break-even"
              value={breakEven?.breakEvenDays != null ? `${breakEven.breakEvenDays.toFixed(1)} days` : "No positive carry yet"}
              accent="text-emerald-300"
            />
          </div>
        </motion.div>

        <motion.div
          whileHover={{ scale: 1.01 }}
          className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-md"
        >
          <div className="mb-3 flex items-center gap-2">
            <Layers3 className="h-4 w-4 text-cyan-300" />
            <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Route Matrix</h3>
          </div>

          <div className="space-y-3">
            {routes.length > 0 ? routes.slice(0, 4).map((item) => (
              <div
                key={item.id}
                className={`rounded-xl border p-3 ${item.id === route?.id ? "border-cyan-400/25 bg-cyan-500/8" : "border-white/8 bg-black/20"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-sm text-zinc-100">{item.bridgeName}</div>
                    <div className="mt-1 text-xs text-zinc-500">
                      {item.fromChain} {"->"} {item.toChain} · {item.stepCount} steps
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1">
                    {item.tags.map((tag) => (
                      <span key={`${item.id}-${tag}`} className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] text-zinc-300">
                        {tag}
                      </span>
                    ))}
                    {item.id === route?.id && (
                      <span className="rounded-full bg-cyan-400/15 px-2 py-0.5 text-[11px] text-cyan-300">Active primary route</span>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <MiniStat label="Min received" value={item.toAmountMin} />
                  <MiniStat label="Total cost" value={`$${item.totalCostUsd.toFixed(2)}`} />
                  <MiniStat label="Latency" value={item.estimatedMinutes ? `${item.estimatedMinutes}m` : "--"} />
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <MiniStat label="Net after 7d" value={item.netAfter7DaysUsd != null ? `$${item.netAfter7DaysUsd.toFixed(2)}` : "No positive carry yet"} />
                  <MiniStat label="Net after 30d" value={item.netAfter30DaysUsd != null ? `$${item.netAfter30DaysUsd.toFixed(2)}` : "No positive carry yet"} />
                </div>

                <div className="mt-3 rounded-lg border border-white/8 bg-black/20 px-3 py-2 text-xs text-zinc-300">
                  <div className="text-[11px] uppercase tracking-wider text-zinc-500">Ranking Reason</div>
                  <div className="mt-1">{item.rankingReason}</div>
                </div>
              </div>
            )) : (
              <p className="text-sm text-zinc-500">Manual execution will populate this panel with LI.FI MCP route candidates.</p>
            )}
          </div>
        </motion.div>

        <div className="grid gap-4 xl:grid-cols-2">
          <motion.div
            whileHover={{ scale: 1.01 }}
            className="rounded-2xl border border-emerald-400/15 bg-[linear-gradient(180deg,rgba(16,185,129,0.08),rgba(9,9,11,0.88))] p-4"
          >
            <div className="mb-3 flex items-center gap-2">
              <Gauge className="h-4 w-4 text-emerald-300" />
              <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Break-Even</h3>
            </div>

            {breakEven ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-white/8 bg-black/20 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-zinc-500">Net Yield Edge</div>
                  <div className="mt-1 font-mono text-2xl text-emerald-200">{breakEven.deltaApy.toFixed(2)}%</div>
                  <div className="mt-1 text-xs text-zinc-400">
                    Position size ${breakEven.amountUsd.toFixed(0)} · Annual net uplift ${breakEven.annualizedNetYieldUsd.toFixed(2)}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <MiniStat label="Daily uplift" value={`$${breakEven.dailyNetYieldUsd.toFixed(2)}`} />
                  <MiniStat label="Friction cost" value={`$${breakEven.estimatedCostsUsd.toFixed(2)}`} />
                  <MiniStat label="Net after 7d" value={`$${breakEven.netAfter7DaysUsd.toFixed(2)}`} />
                  <MiniStat label="Net after 30d" value={`$${breakEven.netAfter30DaysUsd.toFixed(2)}`} />
                </div>
              </div>
            ) : (
              <p className="text-sm text-zinc-500">Waiting for break-even analytics from the execution layer.</p>
            )}
          </motion.div>

          <motion.div
            whileHover={{ scale: 1.01 }}
            className="rounded-2xl border border-amber-400/15 bg-[linear-gradient(180deg,rgba(245,158,11,0.08),rgba(9,9,11,0.88))] p-4"
          >
            <div className="mb-3 flex items-center gap-2">
              <Wallet className="h-4 w-4 text-amber-300" />
              <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Wallet Readiness</h3>
            </div>

            {readiness ? (
              <div className="space-y-3">
                <ReadinessRow label={`${readiness.sourceTokenSymbol} balance`} ok={readiness.sourceBalanceReady} current={readiness.sourceBalance} required={readiness.requiredSourceAmount} />
                <ReadinessRow label="Allowance" ok={readiness.allowanceReady} current={readiness.allowance ?? "Not required"} required={readiness.requiredAllowance ?? "Not required"} />
                <ReadinessRow label={`${readiness.nativeTokenSymbol} gas`} ok={readiness.gasReady} current={readiness.nativeBalance} required={readiness.recommendedGasAmount ?? "Pending estimate"} />

                <div className="rounded-xl border border-white/8 bg-black/20 p-3 text-xs text-zinc-300">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="uppercase tracking-wider text-zinc-500">Execution verdict</span>
                    <span className={`rounded-full px-2 py-0.5 ${readiness.overallReady ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"}`}>
                      {readiness.overallReady ? "Ready" : "Not Ready"}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {readiness.messages.map((message) => (
                      <div key={message}>• {message}</div>
                    ))}
                  </div>
                  <div className="mt-2 text-zinc-500">
                    Suggested gas budget {readiness.recommendedGasUsd != null ? `≈ $${readiness.recommendedGasUsd.toFixed(2)}` : "Unavailable"}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-zinc-500">Waiting for LI.FI MCP to return balances, allowance, and gas guidance.</p>
            )}
          </motion.div>
        </div>

        <motion.div
          whileHover={{ scale: 1.01 }}
          className="rounded-2xl border border-fuchsia-400/15 bg-[radial-gradient(circle_at_top_right,rgba(217,70,239,0.10),transparent_35%),linear-gradient(180deg,rgba(24,24,27,0.95),rgba(9,9,11,0.95))] p-4"
        >
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-fuchsia-300" />
            <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Yield Zap Preview</h3>
          </div>

          {zapPreview ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-white/8 bg-black/20 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-zinc-100">{zapPreview.summary}</div>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] ${zapPreview.transactionReady ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"}`}>
                    {zapPreview.mode}
                  </span>
                </div>
                {zapPreview.template && (
                  <div className="mt-2 text-xs text-fuchsia-300">Protocol template: {zapPreview.template}</div>
                )}
                {zapPreview.reason && (
                  <div className="mt-2 text-xs text-zinc-500">{zapPreview.reason}</div>
                )}
              </div>

              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4 text-xs">
                <MiniStat label="Call count" value={String(zapPreview.callCount)} />
                <MiniStat label="Target contract" value={shorten(zapPreview.targetContractAddress ?? "Not configured")} />
                <MiniStat label="Min received" value={zapPreview.toAmountMin ?? "--"} />
                <MiniStat label="Total cost" value={zapPreview.totalCostUsd != null ? `$${zapPreview.totalCostUsd.toFixed(2)}` : "--"} />
              </div>

              <div className="grid gap-2 md:grid-cols-2 text-xs">
                <MiniStat label="Target asset" value={shorten(zapPreview.targetTokenAddress ?? "Not configured")} />
                <MiniStat label="Receiver" value={shorten(zapPreview.receiverAddress ?? "Not configured")} />
              </div>

              <div className="rounded-xl border border-white/8 bg-black/20 p-3 text-xs text-zinc-300">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500">Contract Call</div>
                <div className="mt-2 font-mono break-all text-zinc-400">
                  {zapPreview.targetCallDataPreview ? shorten(zapPreview.targetCallDataPreview, 34) : "Calldata not configured"}
                </div>
                <div className="mt-2 text-zinc-500">
                  Included Tools: {zapPreview.includedStepTools.length > 0 ? zapPreview.includedStepTools.join(" / ") : "Waiting for response"}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-500">Click the button to render the get-quote-with-calls yield Zap preview.</p>
          )}
        </motion.div>

        <div className="space-y-3">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={onInitZap}
            disabled={isExecuting}
            className="w-full rounded-xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-amber-500/90 px-4 py-3 font-semibold text-white shadow-lg shadow-violet-500/20 transition-all hover:shadow-violet-500/30 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isExecuting
              ? "Requesting the latest LI.FI quote..."
              : "Trigger Cross-Chain Decision & LI.FI Quote"}
          </motion.button>
          <p className="text-xs text-zinc-500">
            The dashboard monitors by default. Clicking the button generates unsigned route previews, break-even analytics, wallet readiness checks, and a yield Zap preview.
          </p>
        </div>

        <motion.div
          initial={{ opacity: 0.8 }}
          animate={{ opacity: 1 }}
          className="rounded-xl border border-white/10 bg-zinc-900/60 p-4"
        >
          <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-500">
            Cross-Chain Progress
          </h3>
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-1 flex-wrap gap-1">
              {STEPS.map((step, i) => (
                <span
                  key={step}
                  className={`rounded px-2 py-0.5 text-xs ${
                    i < currentStepIndex
                      ? "bg-emerald-500/20 text-emerald-400"
                      : i === currentStepIndex
                        ? "bg-amber-500/20 text-amber-400"
                        : "bg-zinc-800 text-zinc-500"
                  }`}
                >
                  {step}
                </span>
              ))}
            </div>
            {isExecuting && (
              <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
            )}
          </div>
          <p className="mt-2 text-xs text-zinc-400">
            {execution?.message ?? "No quote requested yet. The execution layer is standing by."}
          </p>
          {route && (
            <p className="mt-2 text-xs text-cyan-400">
              Min received: {route.toAmountMin} {route.toToken} ·
              {route.transactionReady ? " unsigned transaction request ready" : " quote is for analysis only"}
            </p>
          )}
          {recommendation?.targetPool && !route && (
            <p className="mt-2 text-xs text-emerald-400">
              Candidate migration: {recommendation.sourcePool.chain} {recommendation.sourcePool.protocol} → {recommendation.targetPool.chain} {recommendation.targetPool.protocol}
            </p>
          )}
        </motion.div>
      </div>
    </motion.section>
  );
}

function MetricCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div className="rounded-xl border border-white/8 bg-black/20 p-3">
      <div className="text-[11px] uppercase tracking-wider text-zinc-500">{label}</div>
      <div className={`mt-1 font-mono text-lg ${accent}`}>{value}</div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="mt-1 text-sm text-zinc-100">{value}</div>
    </div>
  );
}

function ReadinessRow({
  label,
  ok,
  current,
  required,
}: {
  label: string;
  ok: boolean;
  current: string;
  required: string;
}) {
  return (
    <div className="rounded-xl border border-white/8 bg-black/20 p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-zinc-100">
          {ok ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <AlertTriangle className="h-4 w-4 text-amber-300" />}
          {label}
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${ok ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"}`}>
          {ok ? "OK" : "Action Needed"}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-zinc-400">
        <div>Current: {current}</div>
        <div>Required: {required}</div>
      </div>
    </div>
  );
}

function shorten(value: string, size = 18): string {
  if (value.length <= size * 2) {
    return value;
  }
  return `${value.slice(0, size)}...${value.slice(-size)}`;
}
