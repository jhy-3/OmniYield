"use client";

import { Suspense, startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GlobalStatusBar } from "@/components/GlobalStatusBar";
import { DeepOnChainRadar } from "@/components/DeepOnChainRadar";
import { AgentBrainTerminal } from "@/components/AgentBrainTerminal";
import { ExecutionZapPanel } from "@/components/ExecutionZapPanel";
import type { ExecuteResponse, MonitorSnapshot } from "@/types/agent";

export default function DashboardPage() {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [execution, setExecution] = useState<ExecuteResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isExecuting, setIsExecuting] = useState(false);
  const [streamState, setStreamState] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const [streamNotice, setStreamNotice] = useState<string | null>(null);
  const reconnectAttemptsRef = useRef(0);

  const loadSnapshot = useCallback(async () => {
    const response = await fetch("/api/monitor", { cache: "no-store" });
    const data = (await response.json()) as MonitorSnapshot;
    startTransition(() => {
      setSnapshot(data);
    });
  }, []);

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | null = null;
    let stream: EventSource | null = null;

    const connect = () => {
      if (!active) return;
      setStreamState(reconnectAttemptsRef.current > 0 ? "reconnecting" : "connecting");
      stream = new EventSource("/api/monitor/stream");

      stream.addEventListener("open", () => {
        if (!active) return;
        reconnectAttemptsRef.current = 0;
        setStreamState("live");
        setStreamNotice(null);
      });

      stream.addEventListener("snapshot", ((event: MessageEvent<string>) => {
        const nextSnapshot = JSON.parse(event.data) as MonitorSnapshot;
        if (!active) return;
        startTransition(() => {
          setSnapshot(nextSnapshot);
        });
        setIsLoading(false);
        setStreamState("live");
      }) as EventListener);

      stream.addEventListener("error", (() => {
        if (!active) return;
        reconnectAttemptsRef.current += 1;
        setStreamState("reconnecting");
        setStreamNotice(`Live stream interrupted. Reconnecting attempt ${reconnectAttemptsRef.current}...`);
        stream?.close();
        void loadSnapshot().finally(() => setIsLoading(false));
        reconnectTimer = window.setTimeout(connect, Math.min(10_000, reconnectAttemptsRef.current * 1_500));
      }) as EventListener);
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer != null) {
        window.clearTimeout(reconnectTimer);
      }
      stream?.close();
    };
  }, [loadSnapshot]);

  const handleInitZap = useCallback(async () => {
    setIsExecuting(true);
    try {
      const response = await fetch("/api/execute", {
        method: "POST",
      });
      const data = (await response.json()) as ExecuteResponse;
      startTransition(() => {
        setExecution(data);
      });
      await loadSnapshot();
    } finally {
      setIsExecuting(false);
    }
  }, [loadSnapshot]);

  const terminalLogs = useMemo(() => {
    if (execution?.terminalLogs?.length) {
      return execution.terminalLogs;
    }
    return snapshot?.terminalLogs ?? [];
  }, [execution, snapshot]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-zinc-950 text-zinc-100">
      {/* Subtle grid + gradient orbs background */}
      <div
        className="pointer-events-none fixed inset-0 bg-[linear-gradient(rgba(139,92,246,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(139,92,246,0.03)_1px,transparent_1px)] bg-[size:48px_48px]"
        aria-hidden
      />
      <div
        className="pointer-events-none fixed -top-40 -right-40 h-80 w-80 rounded-full bg-violet-500/10 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none fixed bottom-0 left-1/2 h-60 w-96 -translate-x-1/2 rounded-full bg-emerald-500/5 blur-3xl"
        aria-hidden
      />

      <div className="relative flex min-h-screen flex-col">
        <GlobalStatusBar
          agents={snapshot?.agents ?? []}
          lastUpdated={snapshot?.generatedAt}
          streamState={streamState}
          streamNotice={streamNotice}
          mcp={snapshot?.mcp ?? null}
        />

        {streamState === "reconnecting" && (
          <div className="border-b border-amber-400/20 bg-amber-500/10 px-6 py-2 text-sm text-amber-200">
            {streamNotice ?? "Live stream disconnected. Automatic reconnection in progress."}
          </div>
        )}

        <main className="flex flex-1 flex-col gap-6 p-6 lg:grid lg:grid-cols-[1fr_1.2fr_1fr] lg:grid-rows-1 lg:gap-6 lg:p-8">
          <aside className="lg:min-w-0">
            <Suspense fallback={<div className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-zinc-500 backdrop-blur-md">Restoring filter state...</div>}>
              <DeepOnChainRadar
                currentPool={snapshot?.currentPool ?? null}
                spotlightPools={snapshot?.spotlightPools ?? []}
                recommendation={snapshot?.recommendation ?? null}
                analysis={snapshot?.analysis ?? null}
                isLoading={isLoading}
              />
            </Suspense>
          </aside>

          <section className="flex min-h-0 flex-col lg:min-w-0">
            <AgentBrainTerminal logs={terminalLogs} isLoading={isLoading} />
          </section>

          <aside className="lg:min-w-0">
            <ExecutionZapPanel
              recommendation={snapshot?.recommendation ?? null}
              execution={execution}
              onInitZap={handleInitZap}
              isExecuting={isExecuting}
            />
          </aside>
        </main>
      </div>
    </div>
  );
}
