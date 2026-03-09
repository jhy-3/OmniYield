import { spawn } from "child_process";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: number;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id?: number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

interface McpClientOptions {
  command: string;
  args: string[];
}

const encodeMessage = (payload: object): string => {
  const body = JSON.stringify(payload);
  return `Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`;
};

const safeJsonParse = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export class McpClient {
  private readonly command: string;
  private readonly args: string[];
  private requestId = 1;

  constructor(options: McpClientOptions) {
    this.command = options.command;
    this.args = options.args;
  }

  async callTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const proc = spawn(this.command, this.args, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdoutBuffer = "";
    let stderrBuffer = "";

    proc.stdout.setEncoding("utf8");
    proc.stderr.setEncoding("utf8");

    proc.stdout.on("data", (chunk: string) => {
      stdoutBuffer += chunk;
    });
    proc.stderr.on("data", (chunk: string) => {
      stderrBuffer += chunk;
    });

    const writeReq = (req: JsonRpcRequest) => {
      proc.stdin.write(encodeMessage(req));
    };

    const initializeId = this.requestId++;
    writeReq({
      jsonrpc: "2.0",
      id: initializeId,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "omniyield", version: "1.0.0" },
      },
    });

    writeReq({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });

    const callId = this.requestId++;
    writeReq({
      jsonrpc: "2.0",
      id: callId,
      method: "tools/call",
      params: {
        name: toolName,
        arguments: args,
      },
    });

    proc.stdin.end();

    await new Promise<void>((resolve, reject) => {
      proc.on("error", reject);
      proc.on("close", (code) => {
        if (code !== 0 && code !== null) {
          reject(
            new Error(
              `MCP process exited with code ${code}. stderr: ${stderrBuffer}`
            )
          );
          return;
        }
        resolve();
      });
    });

    const responses = this.extractResponses(stdoutBuffer);
    const match = responses.find((r) => r.id === callId);

    if (!match) {
      throw new Error(
        `No MCP response for tool ${toolName}. Raw stdout: ${stdoutBuffer}`
      );
    }

    if (match.error) {
      throw new Error(
        `MCP tool error (${toolName}): ${match.error.message}`
      );
    }

    return match.result;
  }

  private extractResponses(stdout: string): JsonRpcResponse[] {
    const bodies: string[] = [];
    let cursor = 0;

    while (cursor < stdout.length) {
      const headerEnd = stdout.indexOf("\r\n\r\n", cursor);
      if (headerEnd === -1) break;

      const header = stdout.slice(cursor, headerEnd);
      const lengthLine = header
        .split("\r\n")
        .find((line) => line.toLowerCase().startsWith("content-length:"));

      if (!lengthLine) {
        cursor = headerEnd + 4;
        continue;
      }

      const length = Number(lengthLine.split(":")[1]?.trim() ?? "0");
      if (!Number.isFinite(length) || length <= 0) {
        cursor = headerEnd + 4;
        continue;
      }

      const bodyStart = headerEnd + 4;
      const bodyEnd = bodyStart + length;
      const body = stdout.slice(bodyStart, bodyEnd);
      if (body.length < length) break;

      bodies.push(body);
      cursor = bodyEnd;
    }

    // 兼容某些实现直接输出 JSON 行，不带 Content-Length。
    if (bodies.length === 0) {
      const fallback = stdout
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => safeJsonParse(s))
        .filter((v): v is JsonRpcResponse => Boolean(v));
      return fallback;
    }

    return bodies
      .map((b) => safeJsonParse(b))
      .filter((v): v is JsonRpcResponse => Boolean(v));
  }
}

