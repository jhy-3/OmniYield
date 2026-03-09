"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SelfHostedExecutorAgent = void 0;
const config_1 = require("../config");
const lifi_1 = require("../services/lifi");
const routeSelector_1 = require("../services/routeSelector");
const validators_1 = require("../safety/validators");
class SelfHostedExecutorAgent {
    constructor(params) {
        this.lifi = new lifi_1.LifiService();
        this.portfolioTotalWei = params.portfolioTotalWei;
        this.broadcastEnabled = process.env.BROADCAST_ENABLED === "true";
    }
    async getSupportedChains() {
        const chains = await this.lifi.getChains();
        return chains.map((c) => ({ id: c.id, name: c.name }));
    }
    async getQuoteForInstruction(instruction) {
        const { quote } = await this.getQuoteWithRouteSelection(instruction);
        return quote;
    }
    async getQuoteWithRouteSelection(instruction) {
        const params = {
            fromChainId: instruction.sourceChainId,
            toChainId: instruction.targetChainId,
            fromTokenAddress: instruction.sourceTokenAddress,
            toTokenAddress: instruction.targetTokenAddress,
            fromAmount: instruction.amountWei.toString(),
            fromAddress: instruction.fromAddress,
            // 说明：当前仅使用简单 /quote 接口做成本估算，LI.FI 要求 toAddress 为“接收地址”（通常是用户钱包），
            // 因此这里暂时使用 fromAddress 作为报价接收方。真正的 Zap 存入协议应通过 getContractCallsQuote 完成。
            toAddress: instruction.fromAddress,
            slippageBps: instruction.slippageBps,
        };
        const allRoutes = await this.lifi.getQuotesWithAlternatives(params);
        if (allRoutes.length === 0) {
            throw new Error("LI.FI 无可用路线，可解释性回退：All available bridges exceed 0.5% slippage tolerance");
        }
        const selected = (0, routeSelector_1.selectBestRoute)(allRoutes) ?? allRoutes[0];
        const decisionCot = (0, routeSelector_1.formatRouteDecisionCot)(allRoutes, selected);
        return {
            quote: selected,
            allRoutes,
            decisionCot,
        };
    }
    async execute(instruction, quote) {
        (0, validators_1.assertWhitelist)(instruction);
        (0, validators_1.assertRebalanceSize)(instruction, this.portfolioTotalWei, config_1.config.safety);
        const fakeTxHash = `0x${instruction.id.slice(0, 62)}`;
        console.log("执行官收到指令：");
        console.log({
            instruction,
            quoteEstimate: quote.estimate,
        });
        if (!this.broadcastEnabled) {
            return {
                instructionId: instruction.id,
                status: "QUOTE_RECEIVED",
                details: "当前仅生成未签名报价与路由建议，未真实广播交易，因此不会轮询假交易哈希。",
            };
        }
        const status = await this.lifi.waitForCompletion(fakeTxHash, config_1.config.safety.pollingIntervalMs, config_1.config.safety.statusMaxWaitMs);
        const result = {
            instructionId: instruction.id,
            status,
            txHash: fakeTxHash,
            details: status === "COMPLETED"
                ? "模拟执行完成（演示环境下未真正签名广播交易）"
                : "模拟执行结束",
        };
        return result;
    }
}
exports.SelfHostedExecutorAgent = SelfHostedExecutorAgent;
