import { config } from "../config";
import {
  DataIndexerOutput,
  LifiQuote,
  RebalanceDecision,
  RebalanceNPVBreakdown,
} from "../types";

const sumUsd = (items?: Array<{ amountUSD?: string }>): number => {
  if (!items) return 0;
  return items.reduce((acc, item) => {
    const v = item.amountUSD ? Number(item.amountUSD) : 0;
    return acc + (Number.isFinite(v) ? v : 0);
  }, 0);
};

export interface RiskAssessorParams {
  notionalCapitalUsd: number;
  dwellTimeDays: number;
}

export class QuantRiskAssessorAgent {
  private readonly notionalCapitalUsd: number;
  private readonly dwellTimeDays: number;

  constructor(params: RiskAssessorParams) {
    this.notionalCapitalUsd = params.notionalCapitalUsd;
    this.dwellTimeDays = params.dwellTimeDays;
  }

  assess(
    data: DataIndexerOutput,
    quote: LifiQuote | null
  ): RebalanceDecision {
    const { sourcePool, targetPool } = data;

    if (
      targetPool.utilization >
      config.safety.utilizationHighRiskThreshold
    ) {
      return {
        shouldExecute: false,
        reason: `目标池利用率过高 (${(
          targetPool.utilization * 100
        ).toFixed(2)}%)，超过阈值 ${(config.safety.utilizationHighRiskThreshold *
          100
        ).toFixed(2)}%`,
        amountUsd: 0,
        npv: 0,
        breakdown: {
          sourceApy: sourcePool.realYieldApy,
          targetApy: targetPool.realYieldApy,
          deltaApy: targetPool.realYieldApy - sourcePool.realYieldApy,
          expectedGrossYieldUsd: 0,
          expectedCostsUsd: 0,
          safetyFactor: config.safety.npvSafetyFactor,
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
          safetyFactor: config.safety.npvSafetyFactor,
        },
      };
    }

    const dwellTimeYearFraction = this.dwellTimeDays / 365;
    const amountUsd = this.notionalCapitalUsd;
    const expectedGrossYieldUsd =
      deltaApy * amountUsd * dwellTimeYearFraction;

    const costFromQuote =
      quote?.estimate?.feeCosts || quote?.estimate?.gasCosts
        ? sumUsd(quote?.estimate?.feeCosts) +
          sumUsd(quote?.estimate?.gasCosts)
        : 0;

    const safetyFactor = config.safety.npvSafetyFactor;
    const expectedCostsUsd = costFromQuote * safetyFactor;
    const npv = expectedGrossYieldUsd - expectedCostsUsd;

    const breakdown: RebalanceNPVBreakdown = {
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
        reason: `NPV 为负 (${npv.toFixed(
          2
        )} USD)，预期收益无法覆盖跨链成本与安全系数`,
        amountUsd,
        npv,
        breakdown,
      };
    }

    return {
      shouldExecute: true,
      reason: `NPV 为正 (${npv.toFixed(
        2
      )} USD)，通过风险调整后收益与成本校验`,
      amountUsd,
      npv,
      breakdown,
    };
  }
}

