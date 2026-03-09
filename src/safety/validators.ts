import { SafetyConfig } from "../config";
import { RebalanceInstruction } from "../types";
import { isContractWhitelisted } from "./whitelist";

export const assertWhitelist = (instruction: RebalanceInstruction) => {
  if (
    !isContractWhitelisted(
      instruction.targetChainId,
      instruction.toContractAddress
    )
  ) {
    throw new Error(
      `目标合约地址未在白名单中: ${instruction.toContractAddress}`
    );
  }
};

export const assertRebalanceSize = (
  instruction: RebalanceInstruction,
  portfolioTotalWei: bigint,
  safety: SafetyConfig
) => {
  if (portfolioTotalWei === 0n) return;
  const ratio =
    Number(instruction.amountWei) / Number(portfolioTotalWei);
  if (ratio > safety.maxSingleRebalanceRatio) {
    throw new Error(
      `单次跨链重平衡资金比例过大: ${(ratio * 100).toFixed(
        2
      )}% > ${(safety.maxSingleRebalanceRatio * 100).toFixed(2)}%`
    );
  }
};

