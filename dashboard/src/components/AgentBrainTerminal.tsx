"use client";

import { Terminal } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import type { TerminalLogItem } from "@/types/agent";

interface AgentBrainTerminalProps {
  logs: TerminalLogItem[];
  isLoading?: boolean;
}

export function AgentBrainTerminal({ logs, isLoading = false }: AgentBrainTerminalProps) {
  const statusClassName: Record<NonNullable<TerminalLogItem["status"]>, string> = {
    info: "border-cyan-400/20 bg-cyan-500/5",
    success: "border-emerald-400/20 bg-emerald-500/5",
    warning: "border-amber-400/20 bg-amber-500/5",
    error: "border-red-400/20 bg-red-500/5",
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.1 }}
      className="flex flex-col gap-3"
    >
      <div className="flex items-center gap-2">
        <Terminal className="h-5 w-5 text-emerald-400" />
        <h2 className="font-mono text-sm font-semibold uppercase tracking-wider text-zinc-300">
          Agent Brain Terminal
        </h2>
      </div>

      <motion.div
        layout
        className="flex min-h-[280px] flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-950/90 font-mono text-sm shadow-2xl backdrop-blur-md"
      >
        <div className="flex items-center gap-2 border-b border-white/10 bg-black/40 px-4 py-2">
          <span className="h-2 w-2 rounded-full bg-red-500/80" />
          <span className="h-2 w-2 rounded-full bg-amber-500/80" />
          <span className="h-2 w-2 rounded-full bg-emerald-500/80" />
          <span className="ml-2 text-xs text-zinc-500">agent-brain.log</span>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <AnimatePresence mode="popLayout">
            {logs.map((log, i) => (
              <motion.div
                key={`${log.id}-${i}`}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className={`mb-3 rounded-xl border p-3 ${statusClassName[log.status ?? "info"]}`}
              >
                <div className="flex w-full items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 text-zinc-500">[{log.ts}]</span>
                    <span className={`shrink-0 font-semibold ${log.color}`}>
                      [{log.role}]
                    </span>
                  </div>
                  <span className="text-[11px] uppercase tracking-[0.2em] text-zinc-500">
                    {log.title}
                  </span>
                </div>

                <div className="mt-2 w-full text-sm text-zinc-200">{log.summary}</div>

                {log.metrics && log.metrics.length > 0 && (
                  <div className="mt-3 grid w-full gap-2 md:grid-cols-2 xl:grid-cols-4">
                    {log.metrics.map((metric) => (
                      <div key={`${log.id}-${metric.label}`} className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
                        <div className="text-[11px] uppercase tracking-wider text-zinc-500">{metric.label}</div>
                        <div className="mt-1 text-sm text-zinc-100">{metric.value}</div>
                      </div>
                    ))}
                  </div>
                )}

                {log.details.length > 0 && (
                  <div className="mt-3 w-full space-y-1 text-sm text-zinc-300">
                    {log.details.map((detail) => (
                      <div key={`${log.id}-${detail}`}>• {detail}</div>
                    ))}
                  </div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
          {(isLoading || logs.length === 0) && (
            <motion.span
              animate={{ opacity: [0.4, 1, 0.4] }}
              transition={{ repeat: Infinity, duration: 0.8 }}
              className="inline-block h-4 w-2 bg-emerald-400"
            />
          )}
          {!isLoading && logs.length === 0 && (
            <p className="mt-3 text-sm text-zinc-500">Waiting for the latest monitoring snapshot...</p>
          )}
        </div>
      </motion.div>
    </motion.section>
  );
}
