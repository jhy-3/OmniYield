"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertRebalanceSize = exports.assertWhitelist = void 0;
const whitelist_1 = require("./whitelist");
const assertWhitelist = (instruction) => {
    if (!(0, whitelist_1.isContractWhitelisted)(instruction.targetChainId, instruction.toContractAddress)) {
        throw new Error(`目标合约地址未在白名单中: ${instruction.toContractAddress}`);
    }
};
exports.assertWhitelist = assertWhitelist;
const assertRebalanceSize = (instruction, portfolioTotalWei, safety) => {
    if (portfolioTotalWei === 0n)
        return;
    const ratio = Number(instruction.amountWei) / Number(portfolioTotalWei);
    if (ratio > safety.maxSingleRebalanceRatio) {
        throw new Error(`单次跨链重平衡资金比例过大: ${(ratio * 100).toFixed(2)}% > ${(safety.maxSingleRebalanceRatio * 100).toFixed(2)}%`);
    }
};
exports.assertRebalanceSize = assertRebalanceSize;
