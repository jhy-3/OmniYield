import axios, { AxiosInstance } from "axios";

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

export interface McpHttpClientOptions {
  url: string;
  apiKey?: string;
}

/**
 * MCP client over HTTP (Streamable HTTP transport).
 * 用于连接官方托管的 LI.FI MCP（如 https://mcp.li.quest/mcp），无需本地安装任何包。
 */
export class McpHttpClient {
  private readonly url: string;
  private readonly apiKey?: string;
  private requestId = 1;
  private sessionId: string | null = null;
  private client: AxiosInstance;

  constructor(options: McpHttpClientOptions) {
    this.url = options.url.replace(/\/$/, "");
    this.apiKey = options.apiKey;
    this.client = axios.create({
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(this.apiKey
          ? { "X-LiFi-Api-Key": this.apiKey }
          : {}),
      },
      timeout: 60_000,
    });
  }

  async callTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    if (!this.sessionId) {
      await this.initialize();
    }

    const id = this.requestId++;
    const req: JsonRpcRequest = {
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: toolName, arguments: args },
    };

    const headers: Record<string, string> = {};
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;

    const res = await this.client.post(this.url, req, {
      headers,
      validateStatus: () => true,
    });
    if (res.status !== 200) {
      throw new Error(
        `MCP HTTP ${res.status}: ${res.statusText}`
      );
    }
    const data = res.data as JsonRpcResponse;

    if (data.error) {
      throw new Error(
        `MCP tool error (${toolName}): ${data.error.message}`
      );
    }
    return data.result;
  }

  private async initialize(): Promise<void> {
    const id = this.requestId++;
    const req: JsonRpcRequest = {
      jsonrpc: "2.0",
      id,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "omniyield", version: "1.0.0" },
      },
    };

    const res = await this.client.post(this.url, req, {
      validateStatus: () => true,
    });
    if (res.status !== 200) {
      throw new Error(
        `MCP initialize HTTP ${res.status}: ${res.statusText}`
      );
    }
    const sessionId =
      res.headers["mcp-session-id"] ?? res.headers["Mcp-Session-Id"];
    if (sessionId && typeof sessionId === "string") {
      this.sessionId = sessionId.trim();
    }
    if (res.data?.error) {
      throw new Error(
        `MCP initialize failed: ${res.data.error.message}`
      );
    }

    const notif = {
      jsonrpc: "2.0",
      method: "notifications/initialized",
    };
    const headers: Record<string, string> = {};
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;
    await this.client.post(this.url, notif, {
      headers,
      validateStatus: () => true,
    });
  }
}
