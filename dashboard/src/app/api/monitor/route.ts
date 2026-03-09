import { NextResponse } from "next/server";
import { buildMonitorSnapshot } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snapshot = await buildMonitorSnapshot();
    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      {
        generatedAt: new Date().toISOString(),
        universeSize: 0,
        currentPool: null,
        spotlightPools: [],
        recommendation: null,
        analysis: null,
        agents: [
          {
            id: "data",
            label: "Data Indexer",
            status: "error",
            detail: message,
          },
          {
            id: "risk",
            label: "Quant Risk",
            status: "standby",
            detail: "Waiting for upstream data recovery",
          },
          {
            id: "mcp",
            label: "LI.FI MCP",
            status: "standby",
            detail: "Waiting for manual trigger",
          },
        ],
        terminalLogs: [
          {
            id: `error-${Date.now()}`,
            role: "Data Indexer",
            title: "Monitoring data error",
            summary: `Live data fetch failed: ${message}`,
            details: ["The API has entered degraded response mode and is waiting for the next monitoring snapshot to recover."],
            metrics: [
              { label: "Pools", value: "0" },
              { label: "Status", value: "error" },
            ],
            status: "error",
            color: "text-red-400",
            ts: new Date().toTimeString().slice(0, 8),
          },
        ],
      },
      {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }
}
