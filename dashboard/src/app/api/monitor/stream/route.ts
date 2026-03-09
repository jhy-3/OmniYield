import { buildMonitorSnapshot } from "@/lib/market";

export const dynamic = "force-dynamic";

const encoder = new TextEncoder();
const STREAM_INTERVAL_MS = Number(process.env.MONITOR_STREAM_INTERVAL_MS ?? 15000);

function writeSseEvent(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function GET() {
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;

      const pushSnapshot = async () => {
        if (closed) return;
        try {
          const snapshot = await buildMonitorSnapshot();
          controller.enqueue(writeSseEvent("snapshot", snapshot));
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unknown error";
          controller.enqueue(
            writeSseEvent("error", {
              generatedAt: new Date().toISOString(),
              message,
            })
          );
        }
      };

      await pushSnapshot();

      const timer = setInterval(() => {
        void pushSnapshot();
      }, STREAM_INTERVAL_MS);

      const heartbeat = setInterval(() => {
        if (!closed) {
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
        }
      }, 5000);

      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        clearInterval(heartbeat);
        controller.close();
      };

      // @ts-expect-error Next runtime exposes this on cancellation path.
      controller.signal?.addEventListener?.("abort", close);
    },
    cancel() {
      return;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
