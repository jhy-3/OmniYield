import axios from "axios";
import { SUPPORTED_CHAINS } from "../chains";
import { config } from "../config";
import { ExecutionStatus, LifiQuote } from "../types";
import { McpClient } from "./mcpClient";
import { McpHttpClient } from "./mcpHttpClient";

export interface GetQuoteParams {
  fromChainId: number;
  toChainId: number;
  fromTokenAddress: string;
  toTokenAddress: string;
  fromAmount: string;
  fromAddress: string;
  toAddress: string;
  slippageBps: number;
}

export interface GetStatusParams {
  txHash: string;
}

interface LifiStatusResponse {
  status: string;
  substatus?: string;
  txHash?: string;
}

interface LifiChain {
  id: number;
  key?: string;
  name?: string;
}

interface LifiToken {
  chainId: number;
  address: string;
  symbol: string;
  coinKey?: string;
}

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

export class LifiService {
  private readonly baseUrl: string;
  private readonly mock: boolean;
  private readonly apiKey?: string;
  private readonly mcpEnabled: boolean;
  private readonly mcpClient: McpClient | McpHttpClient;
  private tokenCache = new Map<number, LifiToken[]>();
  private addressSymbolCache = new Map<string, string>();

  constructor() {
    this.baseUrl = config.lifiApiUrl;
    this.mock = process.env.LIFI_MOCK !== "false";
    this.apiKey = process.env.LIFI_API_KEY;
    this.mcpEnabled = config.mcp.enabled;
    if (config.mcp.url) {
      this.mcpClient = new McpHttpClient({
        url: config.mcp.url,
        apiKey: this.apiKey,
      });
    } else {
      this.mcpClient = new McpClient({
        command: config.mcp.command,
        args: config.mcp.args,
      });
    }
  }

  async getQuote(params: GetQuoteParams): Promise<LifiQuote> {
    const routes = await this.getQuotesWithAlternatives(params);
    return routes[0] ?? this.buildMockQuote(params, 5, 3, "mock-quote");
  }

  /**
   * 获取多条可选路线（用于多维路由博弈推演）
   * Mock 模式：返回 2 条模拟路线（路线 A 慢便宜，路线 B 快贵）
   * 真实模式：返回单条路线
   */
  async getQuotesWithAlternatives(
    params: GetQuoteParams
  ): Promise<LifiQuote[]> {
    const resolvedParams = await this.resolveQuoteParams(params);

    if (this.mock) {
      return [
        this.buildMockQuote(
          resolvedParams,
          1,
          0.5,
          "mock-route-native",
          "原生跨链桥",
          20 * 60
        ),
        this.buildMockQuote(
          resolvedParams,
          2.5,
          0.2,
          "mock-route-across",
          "Across 意图桥",
          60
        ),
      ];
    }

    if (this.mcpEnabled) {
      try {
        const mcpResult = await this.mcpClient.callTool(
          config.mcp.quoteToolName,
          {
            fromChain: resolvedParams.fromChainId,
            toChain: resolvedParams.toChainId,
            fromToken: resolvedParams.fromTokenAddress,
            toToken: resolvedParams.toTokenAddress,
            fromAmount: resolvedParams.fromAmount,
            fromAddress: resolvedParams.fromAddress,
            toAddress: resolvedParams.toAddress,
            slippage: resolvedParams.slippageBps / 100,
            order: config.poolMode === "headMining" ? "FASTEST" : "CHEAPEST",
          }
        );
        const parsed = this.parseQuoteFromToolResult(mcpResult, resolvedParams);
        if (parsed) return [parsed];
        throw new Error("MCP get-quote 返回结构无法解析");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(
          "[LI.FI MCP] get-quote 失败，回退 REST。可解释性诊断:",
          msg.includes("slippage")
            ? "All available bridges may exceed slippage tolerance"
            : msg
        );
      }
    }

    try {
      const single = await this.getQuoteViaRest(resolvedParams);
      return [single];
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        "[LI.FI REST] get-quote 失败。可解释性回退诊断:",
        msg.includes("slippage") || msg.includes("route")
          ? "All available bridges exceed 0.5% slippage tolerance or no route found"
          : msg
      );
      throw err;
    }
  }

  private buildMockQuote(
    params: GetQuoteParams,
    feeUsd: number,
    gasUsd: number,
    id: string,
    routeName?: string,
    estimatedTransferTimeSeconds?: number
  ): LifiQuote {
    const fromAmount = params.fromAmount;
    const toAmount = params.fromAmount;
    const toAmountMin = (
      BigInt(toAmount) -
      (BigInt(toAmount) * BigInt(params.slippageBps)) / 10_000n
    ).toString();
    return {
      id,
      routeName,
      estimate: {
        fromAmount,
        toAmount,
        toAmountMin,
        feeCosts: [
          { name: routeName ?? "bridgeFee", amountUSD: feeUsd.toString() },
        ],
        gasCosts: [{ amountUSD: gasUsd.toString() }],
        estimatedTransferTimeSeconds,
      },
    };
  }

  async getChains(): Promise<LifiChain[]> {
    if (this.mock) {
      return [
        { id: 1, key: "eth", name: "Ethereum" },
        { id: 137, key: "pol", name: "Polygon" },
      ];
    }

    if (this.mcpEnabled) {
      try {
        const mcpResult = await this.mcpClient.callTool(
          config.mcp.chainsToolName,
          {}
        );
        const parsed = this.parseChainsFromToolResult(mcpResult);
        if (parsed.length > 0) return parsed;
        throw new Error("MCP get-chains 返回为空或无法解析");
      } catch (err) {
        console.warn(
          "[LI.FI MCP] get-chains 失败，回退 REST /chains:",
          err
        );
      }
    }

    const url = `${this.baseUrl}/chains`;
    const response = await axios.get(url, {
      headers: this.apiKey
        ? { "x-lifi-api-key": this.apiKey }
        : undefined,
    });
    const chains = Array.isArray(response.data?.chains)
      ? response.data.chains
      : [];
    return chains.map((c: any) => ({
      id: Number(c.id),
      key: c.key,
      name: c.name,
    }));
  }

  async getStatus(params: GetStatusParams): Promise<LifiStatusResponse> {
    if (this.mock) {
      return {
        status: "DONE",
        substatus: "COMPLETED",
        txHash: params.txHash,
      };
    }

    const url = `${this.baseUrl}/status`;
    const response = await axios.get(url, {
      params: {
        txHash: params.txHash,
      },
      headers: this.apiKey
        ? { "x-lifi-api-key": this.apiKey }
        : undefined,
    });

    return {
      status: response.data.status,
      substatus: response.data.substatus,
      txHash: response.data.txHash,
    };
  }

  async waitForCompletion(
    txHash: string,
    pollingIntervalMs: number,
    maxWaitMs: number
  ): Promise<ExecutionStatus> {
    const start = Date.now();

    while (true) {
      const elapsed = Date.now() - start;
      if (elapsed > maxWaitMs) {
        return "FAILED";
      }

      const status = await this.getStatus({ txHash });
      const mapped = this.mapStatus(status.status, status.substatus);

      if (mapped === "PENDING" || mapped === "BROADCASTED") {
        await sleep(pollingIntervalMs);
        continue;
      }

      return mapped;
    }
  }

  private mapStatus(status: string, substatus?: string): ExecutionStatus {
    const upper = status.toUpperCase();
    const sub = substatus?.toUpperCase();

    if (upper === "PENDING") return "PENDING";
    if (upper === "DONE" && sub === "COMPLETED") return "COMPLETED";
    if (upper === "DONE" && sub === "PARTIAL") return "PARTIAL";
    if (upper === "DONE" && sub === "REFUNDED") return "REFUNDED";
    if (upper === "FAILED") return "FAILED";

    return "PENDING";
  }

  private async getQuoteViaRest(
    params: GetQuoteParams
  ): Promise<LifiQuote> {
    const url = `${this.baseUrl}/quote`;
    const response = await axios.get(url, {
      params: {
        fromChain: params.fromChainId,
        toChain: params.toChainId,
        fromToken: params.fromTokenAddress,
        toToken: params.toTokenAddress,
        fromAmount: params.fromAmount,
        fromAddress: params.fromAddress,
        toAddress: params.toAddress,
        slippage: params.slippageBps / 100,
        order: config.poolMode === "headMining" ? "FASTEST" : "CHEAPEST",
      },
      validateStatus: () => true,
      headers: this.apiKey
        ? { "x-lifi-api-key": this.apiKey }
        : undefined,
    });

    if (response.status !== 200) {
      const message = response.data?.message ?? `LI.FI REST quote 失败: ${response.status}`;
      throw new Error(message);
    }

    return this.normalizeQuote(response.data, params);
  }

  private async resolveQuoteParams(params: GetQuoteParams): Promise<GetQuoteParams> {
    const [fromTokenAddress, toTokenAddress] = await Promise.all([
      this.resolveTokenAddress(params.fromChainId, params.fromTokenAddress),
      this.resolveTokenAddress(params.toChainId, params.toTokenAddress),
    ]);

    return {
      ...params,
      fromTokenAddress,
      toTokenAddress,
    };
  }

  private async resolveTokenAddress(chainId: number, tokenAddress: string): Promise<string> {
    const tokens = await this.getTokensForChain(chainId);
    const normalizedInput = tokenAddress.trim();
    const normalizedAddress = normalizedInput.toLowerCase();
    const byAddress = tokens.find((token) => token.address.toLowerCase() === normalizedAddress);
    if (byAddress) {
      return byAddress.address;
    }

    const bySymbol = this.findTokenBySymbol(tokens, normalizedInput);
    if (bySymbol) {
      return bySymbol.address;
    }

    if (this.isHexAddress(normalizedInput)) {
      const inferredSymbol = await this.inferTokenSymbolFromAnySupportedChain(normalizedInput);
      if (inferredSymbol) {
        const remapped = this.findTokenBySymbol(tokens, inferredSymbol);
        if (remapped) {
          console.warn(
            `[LI.FI] 检测到链 ${chainId} 上的异常 token 地址 ${normalizedInput}，已按符号 ${inferredSymbol} 自动修正为 ${remapped.address}`
          );
          return remapped.address;
        }
      }
    }

    return tokenAddress;
  }

  private async getTokensForChain(chainId: number): Promise<LifiToken[]> {
    const cached = this.tokenCache.get(chainId);
    if (cached) {
      return cached;
    }

    const url = `${this.baseUrl}/tokens`;
    const response = await axios.get(url, {
      params: { chains: String(chainId) },
      headers: this.apiKey
        ? { "x-lifi-api-key": this.apiKey }
        : undefined,
    });
    const tokens: LifiToken[] = Array.isArray(response.data?.tokens?.[String(chainId)])
      ? response.data.tokens[String(chainId)]
      : [];
    tokens.forEach((token: LifiToken) => {
      const symbol = token.coinKey ?? token.symbol;
      if (symbol) {
        this.addressSymbolCache.set(token.address.toLowerCase(), symbol.toUpperCase());
      }
    });
    this.tokenCache.set(chainId, tokens);
    return tokens;
  }

  private findTokenBySymbol(tokens: LifiToken[], tokenRef: string): LifiToken | undefined {
    const normalizedTokenRef = tokenRef.toUpperCase();
    return tokens.find(
      (token) =>
        token.symbol.toUpperCase() === normalizedTokenRef ||
        token.coinKey?.toUpperCase() === normalizedTokenRef
    );
  }

  private async inferTokenSymbolFromAnySupportedChain(tokenAddress: string): Promise<string | null> {
    const normalizedAddress = tokenAddress.toLowerCase();
    const cachedSymbol = this.addressSymbolCache.get(normalizedAddress);
    if (cachedSymbol) {
      return cachedSymbol;
    }

    const chainIds = SUPPORTED_CHAINS.map((chain) => chain.chainId).filter(
      (chainId) => Number.isFinite(chainId) && chainId !== 1151111081099710
    );
    const tokenLists = await Promise.all(
      chainIds.map((chainId) => this.getTokensForChain(chainId).catch(() => []))
    );

    for (const tokens of tokenLists) {
      const matched = tokens.find(
        (token) => token.address.toLowerCase() === normalizedAddress
      );
      if (!matched) {
        continue;
      }

      const symbol = matched.coinKey ?? matched.symbol;
      if (!symbol) {
        return null;
      }

      const normalizedSymbol = symbol.toUpperCase();
      this.addressSymbolCache.set(normalizedAddress, normalizedSymbol);
      return normalizedSymbol;
    }

    return null;
  }

  private isHexAddress(value: string): boolean {
    return /^0x[a-fA-F0-9]{40}$/.test(value);
  }

  private normalizeQuote(
    data: any,
    params: GetQuoteParams
  ): LifiQuote {
    return {
      id: data?.id ?? "api-quote",
      estimate: {
        fromAmount: data?.estimate?.fromAmount ?? params.fromAmount,
        toAmount:
          data?.estimate?.toAmount ??
          data?.estimate?.toAmountMin ??
          "0",
        toAmountMin:
          data?.estimate?.toAmountMin ??
          data?.estimate?.toAmount ??
          "0",
        feeCosts: Array.isArray(data?.estimate?.feeCosts)
          ? data.estimate.feeCosts
          : [],
        gasCosts: Array.isArray(data?.estimate?.gasCosts)
          ? data.estimate.gasCosts
          : [],
      },
    };
  }

  private parseQuoteFromToolResult(
    result: unknown,
    params: GetQuoteParams
  ): LifiQuote | null {
    const obj = result as any;

    if (obj?.isError && Array.isArray(obj?.content)) {
      const errorText = obj.content.find((item: any) => typeof item?.text === "string")?.text;
      throw new Error(errorText ?? "MCP get-quote 返回错误");
    }

    if (obj?.estimate) {
      return this.normalizeQuote(obj, params);
    }
    if (obj?.quote?.estimate) {
      return this.normalizeQuote(obj.quote, params);
    }
    if (Array.isArray(obj?.content)) {
      const text = obj.content.find((item: any) => typeof item?.text === "string")?.text;
      if (!text) {
        return null;
      }
      try {
        const parsed = JSON.parse(text);
        return this.normalizeQuote(parsed, params);
      } catch {
        return null;
      }
    }
    return null;
  }

  private parseChainsFromToolResult(result: unknown): LifiChain[] {
    const obj = result as any;
    if (Array.isArray(obj)) {
      return obj.map((c: any) => ({
        id: Number(c.id),
        key: c.key,
        name: c.name,
      }));
    }
    if (Array.isArray(obj?.chains)) {
      return obj.chains.map((c: any) => ({
        id: Number(c.id),
        key: c.key,
        name: c.name,
      }));
    }
    if (Array.isArray(obj?.content) && obj.content[0]?.text) {
      try {
        const parsed = JSON.parse(obj.content[0].text);
        return this.parseChainsFromToolResult(parsed);
      } catch {
        return [];
      }
    }
    return [];
  }
}

