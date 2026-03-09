"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuantRiskAssessorAgent = void 0;
const config_1 = require("../config");
const sumUsd = (items) => {
    if (!items)
        return 0;
    return items.reduce((acc, item) => {
        const v = item.amountUSD ? Number(item.amountUSD) : 0;
        return acc + (Number.isFinite(v) ? v : 0);
    }, 0);
};
class QuantRiskAssessorAgent {
    constructor(params) {
        this.notionalCapitalUsd = params.notionalCapitalUsd;
        this.dwellTimeDays = params.dwellTimeDays;
    }
    assess(data, quote) {
        const { sourcePool, targetPool } = data;
        if (targetPool.utilization >
            config_1.config.safety.utilizationHighRiskThreshold) {
            return {
                shouldExecute: false,
                reason: `目标池利用率过高 (${(targetPool.utilization * 100).toFixed(2)}%)，超过阈值 ${(config_1.config.safety.utilizationHighRiskThreshold *
                    100).toFixed(2)}%`,
                amountUsd: 0,
                npv: 0,
                breakdown: {
                    sourceApy: sourcePool.realYieldApy,
                    targetApy: targetPool.realYieldApy,
                    deltaApy: targetPool.realYieldApy - sourcePool.realYieldApy,
                    expectedGrossYieldUsd: 0,
                    expectedCostsUsd: 0,
                    safetyFactor: config_1.config.safety.npvSafetyFactor,
                },
            };
        }
        const sourceApy = sourcePool.realYieldApy;
        const targetApy = targetPool.realYieldApy;
        const deltaApy = targetApy - sourceApy;
        if (deltaApy <= 0) {
            return {
                shouldExecute: false,
                reason: "目标池真实收益率并不优于当前池，拒绝重平衡",
                amountUsd: 0,
                npv: 0,
                breakdown: {
                    sourceApy,
                    targetApy,
                    deltaApy,
                    expectedGrossYieldUsd: 0,
                    expectedCostsUsd: 0,
                    safetyFactor: config_1.config.safety.npvSafetyFactor,
                },
            };
        }
        const dwellTimeYearFraction = this.dwellTimeDays / 365;
        const amountUsd = this.notionalCapitalUsd;
        const expectedGrossYieldUsd = deltaApy * amountUsd * dwellTimeYearFraction;
        const costFromQuote = quote?.estimate?.feeCosts || quote?.estimate?.gasCosts
            ? sumUsd(quote?.estimate?.feeCosts) +
                sumUsd(quote?.estimate?.gasCosts)
            : 0;
        const safetyFactor = config_1.config.safety.npvSafetyFactor;
        const expectedCostsUsd = costFromQuote * safetyFactor;
        const npv = expectedGrossYieldUsd - expectedCostsUsd;
        const breakdown = {
            sourceApy,
            targetApy,
            deltaApy,
            expectedGrossYieldUsd,
            expectedCostsUsd,
            safetyFactor,
        };
        if (npv <= 0) {
            return {
                shouldExecute: false,
                reason: `NPV 为负 (${npv.toFixed(2)} USD)，预期收益无法覆盖跨链成本与安全系数`,
                amountUsd,
                npv,
                breakdown,
            };
        }
        return {
            shouldExecute: true,
            reason: `NPV 为正 (${npv.toFixed(2)} USD)，通过风险调整后收益与成本校验`,
            amountUsd,
            npv,
            breakdown,
        };
    }
}
exports.QuantRiskAssessorAgent = QuantRiskAssessorAgent;
