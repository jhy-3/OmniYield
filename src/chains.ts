/**
 * 支持的链配置：Chain ID + 原生代币符号
 * 与 LI.FI / DeFiLlama 等使用的链 ID 保持一致
 */
export interface ChainInfo {
  chainId: number;
  name: string;
  nativeToken: string;
  /** DeFiLlama 链名（如 Ethereum, Polygon） */
  llamaName: string;
}

export const SUPPORTED_CHAINS: ChainInfo[] = [
  { chainId: 1, name: "Ethereum", nativeToken: "ETH", llamaName: "Ethereum" },
  { chainId: 137, name: "Polygon", nativeToken: "MATIC", llamaName: "Polygon" },
  { chainId: 42161, name: "Arbitrum", nativeToken: "ETH", llamaName: "Arbitrum" },
  { chainId: 10, name: "Optimism", nativeToken: "ETH", llamaName: "Optimism" },
  { chainId: 56, name: "BSC", nativeToken: "BNB", llamaName: "BSC" },
  { chainId: 43114, name: "Avalanche", nativeToken: "AVAX", llamaName: "Avalanche" },
  { chainId: 8453, name: "Base", nativeToken: "ETH", llamaName: "Base" },
  {
    chainId: 1151111081099710,
    name: "Solana",
    nativeToken: "SOL",
    llamaName: "Solana",
  },
];

const byChainId = new Map(SUPPORTED_CHAINS.map((c) => [c.chainId, c]));
const byLlamaName = new Map(
  SUPPORTED_CHAINS.map((c) => [c.llamaName.toLowerCase(), c])
);

export function getChainByChainId(chainId: number): ChainInfo | undefined {
  return byChainId.get(chainId);
}

export function getChainByLlamaName(name: string): ChainInfo | undefined {
  return byLlamaName.get(name.toLowerCase());
}

export function isSupportedChainId(chainId: number): boolean {
  return byChainId.has(chainId);
}
