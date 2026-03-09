"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SUPPORTED_CHAINS = void 0;
exports.getChainByChainId = getChainByChainId;
exports.getChainByLlamaName = getChainByLlamaName;
exports.isSupportedChainId = isSupportedChainId;
exports.SUPPORTED_CHAINS = [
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
const byChainId = new Map(exports.SUPPORTED_CHAINS.map((c) => [c.chainId, c]));
const byLlamaName = new Map(exports.SUPPORTED_CHAINS.map((c) => [c.llamaName.toLowerCase(), c]));
function getChainByChainId(chainId) {
    return byChainId.get(chainId);
}
function getChainByLlamaName(name) {
    return byLlamaName.get(name.toLowerCase());
}
function isSupportedChainId(chainId) {
    return byChainId.has(chainId);
}
