"use client";

import { Activity } from "lucide-react";
import { motion } from "framer-motion";
import type { AgentStatusItem, McpStreamStatus } from "@/types/agent";

interface GlobalStatusBarProps {
  agents: AgentStatusItem[];
  lastUpdated?: string;
  streamState: "connecting" | "live" | "reconnecting";
  streamNotice?: string | null;
  mcp?: McpStreamStatus | null;
}

export function GlobalStatusBar({
  agents,
  lastUpdated,
  streamState,
  streamNotice,
  mcp,
}: GlobalStatusBarProps) {
  const mcpTone =
    mcp?.mode === "connected"
      ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
      : mcp?.mode === "fallback"
        ? "border-amber-400/40 bg-amber-500/10 text-amber-200"
        : "border-red-400/40 bg-red-500/10 text-red-200";

  const streamTone =
    streamState === "live"
      ? "bg-emerald-400"
      : streamState === "reconnecting"
        ? "bg-amber-400"
        : "bg-cyan-400";

  return (
    <motion.header
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="sticky top-0 z-50 border-b border-white/10 bg-zinc-950/80 px-6 py-3 backdrop-blur-xl"
    >
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500/30 to-emerald-500/30">
            <Activity className="h-4 w-4 text-emerald-400" />
          </div>
          <div>
            <span className="font-mono text-lg font-semibold tracking-tight text-white">
              OmniQuant Agent Matrix
            </span>
            <div className="mt-1 flex items-center gap-2 text-xs text-zinc-500">
              <span className={`h-2.5 w-2.5 rounded-full ${streamTone} ${streamState === "live" ? "animate-pulse" : ""}`} />
              <span>
                {streamState === "live"
                  ? "SSE stream live"
                  : streamState === "reconnecting"
                    ? "Reconnecting live monitoring"
                    : "Opening stream connection"}
              </span>
              {lastUpdated && (
                <span>
                  Last refresh {new Date(lastUpdated).toLocaleTimeString("en-US", { hour12: false })}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 xl:items-end">
          {mcp && (
            <div className={`rounded-xl border px-3 py-2 ${mcpTone}`}>
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider">
                <span className={`h-2.5 w-2.5 rounded-full ${mcp?.mode === "connected" ? "animate-pulse bg-emerald-300" : mcp?.mode === "fallback" ? "bg-amber-300" : "bg-red-300"}`} />
                MCP Monitor Layer
                <span className="rounded bg-black/20 px-1.5 py-0.5 text-[10px] text-white/80">
                  {mcp.supportedChainCount} Chains
                </span>
              </div>
              <div className="mt-1 text-sm font-medium">{mcp.detail}</div>
              {mcp.chainPreview.length > 0 && (
                <div className="mt-1 text-xs text-white/70">
                  {mcp.chainPreview.join(" · ")}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4">
            {agents.map((agent, i) => (
              <motion.div
                key={agent.id}
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.1 * i, duration: 0.3 }}
                className="flex items-center gap-2"
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    agent.status === "syncing" || agent.status === "monitoring"
                      ? "animate-pulse bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]"
                      : agent.status === "standby" || agent.status === "quoting"
                        ? "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.6)]"
                        : agent.status === "ready"
                          ? "bg-cyan-500 shadow-[0_0_8px_rgba(34,211,238,0.6)]"
                          : "bg-red-500 shadow-[0_0_8px_rgba(248,113,113,0.6)]"
                  }`}
                />
                <span className="text-xs font-medium text-zinc-400">
                  {agent.label} ({agent.detail})
                </span>
              </motion.div>
            ))}
          </div>

          {streamNotice && (
            <div className="text-xs text-amber-300">{streamNotice}</div>
          )}
        </div>
      </div>
    </motion.header>
  );
}
