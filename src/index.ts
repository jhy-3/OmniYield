import { config } from "./config";
import { DataIndexerAgent, DataIndexerConfig } from "./agents/dataIndexer";
import { QuantRiskAssessorAgent } from "./agents/riskAssessor";
import { SelfHostedExecutorAgent } from "./agents/executor";
import { RebalanceInstruction } from "./types";
import { FlowMonitor } from "./services/flowMonitor";
import {
  WhatIfSimulator,
  type WhatIfPoint,
} from "./services/whatIfSimulator";

const toNumberEnv = (key: string, fallback: number): number => {
  const v = process.env[key];
  if (!v) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const parseChainList = (value: string | undefined): number[] => {
  if (!value) return [1, 137, 42161, 10, 8453];
  return value
    .split(",")
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isFinite(item));
};

const parseSymbolList = (value: string | undefined): string[] => {
  if (!value) return ["USDC", "USDT", "DAI"];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
};

const isConfiguredPool = (address: string | undefined): boolean =>
  Boolean(address && !/^0x0+$/i.test(address));

const buildDataIndexerConfig = (): DataIndexerConfig => {
  const sourceChainId = toNumberEnv("SOURCE_CHAIN_ID", 1);
  const targetChainId = toNumberEnv("TARGET_CHAIN_ID", 137);
  const sourcePoolAddress = process.env.SOURCE_POOL_ADDRESS;
  const targetPoolAddress = process.env.TARGET_POOL_ADDRESS;
  const dynamicDiscovery =
    process.env.DYNAMIC_POOL_DISCOVERY !== "false" ||
    !isConfiguredPool(sourcePoolAddress) ||
    !isConfiguredPool(targetPoolAddress);

  return {
    sourcePool: {
      protocol: process.env.SOURCE_PROTOCOL ?? "demo-source-protocol",
      chainId: sourceChainId,
      poolAddress: sourcePoolAddress,
      assetSymbol: process.env.SOURCE_TOKEN_SYMBOL ?? "USDC",
      subgraphUrl: process.env.SOURCE_SUBGRAPH_URL,
      rpcUrl: process.env.SOURCE_RPC_URL,
    },
    targetPool: {
      protocol: process.env.TARGET_PROTOCOL ?? "demo-target-protocol",
      chainId: targetChainId,
      poolAddress: targetPoolAddress,
      assetSymbol: process.env.TARGET_TOKEN_SYMBOL ?? "USDC",
      subgraphUrl: process.env.TARGET_SUBGRAPH_URL,
      rpcUrl: process.env.TARGET_RPC_URL,
    },
    market: {
      enabled: dynamicDiscovery,
      chainIds: parseChainList(process.env.MONITOR_CHAIN_IDS),
      assetSymbols: parseSymbolList(process.env.MONITOR_ASSET_SYMBOLS),
      minTvlUsd: toNumberEnv("MONITOR_MIN_TVL_USD", 500_000),
      maxPools: toNumberEnv("MONITOR_MAX_POOLS", 24),
    },
  };
};

const buildInstruction = (params: {
  sourceChainId: number;
  targetChainId: number;
  sourceTokenAddress?: string;
  targetTokenAddress?: string;
  targetContractAddress?: string;
}): RebalanceInstruction => {
  const decimals = toNumberEnv("TOKEN_DECIMALS", 6);
  const notionalUsd = toNumberEnv("NOTIONAL_USD", 10_000);
  const slippageBps = toNumberEnv(
    "DEFAULT_SLIPPAGE_BPS",
    config.safety.defaultSlippageBps
  );

  const unit = 10n ** BigInt(decimals);
  const amountWei = BigInt(Math.floor(notionalUsd)) * unit;

  return {
    id: `rebalance-${Date.now()}`,
    createdAt: Date.now(),
    sourceChainId: params.sourceChainId,
    targetChainId: params.targetChainId,
    sourceTokenAddress:
      params.sourceTokenAddress ??
      process.env.SOURCE_TOKEN_ADDRESS ??
      "0x0000000000000000000000000000000000000000",
    targetTokenAddress:
      params.targetTokenAddress ??
      process.env.TARGET_TOKEN_ADDRESS ??
      "0x0000000000000000000000000000000000000000",
    fromAddress:
      process.env.EXECUTOR_FROM_ADDRESS ??
      "0x0000000000000000000000000000000000000000",
    toContractAddress:
      params.targetContractAddress ??
      process.env.TARGET_DEPOSIT_CONTRACT ??
      process.env.TARGET_POOL_ADDRESS ??
      "0x0000000000000000000000000000000000000000",
    amountWei,
    slippageBps,
    minReceiveAmountWei: 0n,
  };
};

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function runOnce(
  cycle: number,
  flowMonitor: FlowMonitor
) {
  console.log(
    `\n[Cycle ${cycle}] DeFiLlama 流动监控：拉取协议 TVL 快照并检测跨池/跨协议流动...`
  );
  const flowPairs = await flowMonitor.tick();
  if (flowPairs.length > 0) {
    console.log(
      "[Cycle %d] 检测到 %d 组跨池/跨协议资金流动（流入↔流出金额相近）：",
      cycle,
      flowPairs.length
    );
    flowPairs.forEach((p) => console.log("  -", p.description));
  } else {
    console.log(
      "[Cycle %d] 本窗口内未检测到满足条件的跨池流动对（或为首轮仅建立基线）。",
      cycle
    );
  }

  const dataConfig = buildDataIndexerConfig();
  const dataIndexer = new DataIndexerAgent(dataConfig);

  console.log(
    `\n[Cycle ${cycle}] 数据矿工 Agent 正在拉取链上深层数据...`
  );
  const data = await dataIndexer.run();

  if (data.universeSize != null) {
    console.log(
      "[Cycle %d] 已完成真实多池扫描：%d 个池进入候选宇宙，当前模式 = %s",
      cycle,
      data.universeSize,
      data.discoveryMode ?? "unknown"
    );
  }

  console.log(
    "[Cycle %d] 源池利用率: %s %%",
    cycle,
    (data.sourcePool.utilization * 100).toFixed(2)
  );
  console.log(
    "[Cycle %d] 目标池利用率: %s %%",
    cycle,
    (data.targetPool.utilization * 100).toFixed(2)
  );

  const dwellDays = toNumberEnv("DWELL_DAYS", 7);
  const notionalUsd = toNumberEnv("NOTIONAL_USD", 10_000);

  const riskAssessor = new QuantRiskAssessorAgent({
    notionalCapitalUsd: notionalUsd,
    dwellTimeDays: dwellDays,
  });

  const instruction = buildInstruction({
    sourceChainId: data.sourcePool.chainId,
    targetChainId: data.targetPool.chainId,
    sourceTokenAddress: data.sourcePool.tokenAddress,
    targetTokenAddress: data.targetPool.tokenAddress,
    targetContractAddress: data.targetPool.poolAddress,
  });

  const portfolioTotalWei = instruction.amountWei * 4n;
  const executor = new SelfHostedExecutorAgent({ portfolioTotalWei });
  const autoExecute = process.env.AUTO_EXECUTE === "true";

  console.log(`\n[Cycle ${cycle}] MCP 调用层正在获取 LI.FI 支持链列表...`);
  const chains = await executor.getSupportedChains();
  console.log(
    "[Cycle %d] LI.FI 支持链数量: %d（示例: %s）",
    cycle,
    chains.length,
    chains
      .slice(0, 3)
      .map((c) => `${c.id}${c.name ? `:${c.name}` : ""}`)
      .join(", ")
  );

  console.log(
    `\n[Cycle ${cycle}] MCP 推演介入：自托管执行官 Agent 正在向 LI.FI 获取多路线报价...`
  );
  let quote = null;
  let allRoutes: Awaited<ReturnType<typeof executor.getQuoteWithRouteSelection>>["allRoutes"] = [];
  let decisionCot = "";

  try {
    const quoteResult = await executor.getQuoteWithRouteSelection(instruction);
    quote = quoteResult.quote;
    allRoutes = quoteResult.allRoutes;
    decisionCot = quoteResult.decisionCot;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(
      "[Cycle %d] LI.FI 报价失败，当前周期回退到纯监控模式：%s",
      cycle,
      message
    );
  }

  if (allRoutes.length > 1) {
    console.log(
      "[Cycle %d] MCP 返回 %d 条路线：",
      cycle,
      allRoutes.length
    );
    allRoutes.forEach((r, i) => {
      const fee = (r.estimate.feeCosts ?? []).reduce(
        (a, f) => a + Number(f.amountUSD || 0),
        0
      );
      const gas = (r.estimate.gasCosts ?? []).reduce(
        (a, g) => a + Number(g.amountUSD || 0),
        0
      );
      const time = r.estimate.estimatedTransferTimeSeconds;
      const timeStr = time != null ? `，用时 ${Math.round(time / 60)} 分钟` : "";
      console.log(
        `  路线 ${i + 1}（${r.routeName ?? r.id}）：费用 $${(fee + gas).toFixed(2)}${timeStr}`
      );
    });
    console.log(
      "[Cycle %d] 自治博弈（思维链 Chain of Thought）：",
      cycle
    );
    console.log("  ", decisionCot);
  }

  if (quote) {
    console.log(
      "[Cycle %d] LI.FI 选定报价 (估算费用与滑点后最小接收量)：",
      cycle
    );
    console.log(quote.estimate);
  }
  console.log(
    "[Cycle %d] 当前基准池: %s / %s / %s -> 候选目标池: %s / %s / %s",
    cycle,
    data.sourcePool.chainId,
    data.sourcePool.protocol,
    data.sourcePool.assetSymbol,
    data.targetPool.chainId,
    data.targetPool.protocol,
    data.targetPool.assetSymbol
  );

  console.log(
    `\n[Cycle ${cycle}] 量化风控官 Agent 正在进行 NPV 校验...`
  );
  const decision = riskAssessor.assess(data, quote);

  console.log("[Cycle %d] 风控决策： %s", cycle, decision.reason);
  if (!decision.shouldExecute) {
    if (config.whatIfSimulatorEnabled) {
      console.log(
        `\n[Cycle ${cycle}] 非执行周期：启动 What-If 摩擦力热力图模拟...`
      );
      try {
        const simulator = new WhatIfSimulator({
          fromChainId: data.sourcePool.chainId,
          fromTokenAddress:
            data.sourcePool.normalizedSymbol ??
            data.sourcePool.tokenAddress ??
            process.env.SOURCE_TOKEN_ADDRESS ??
            "0x0000000000000000000000000000000000000000",
          toTokenAddress:
            data.sourcePool.normalizedSymbol ??
            data.targetPool.normalizedSymbol ??
            data.targetPool.tokenAddress ??
            process.env.TARGET_TOKEN_ADDRESS ??
            "0x0000000000000000000000000000000000000000",
          fromAddress:
            process.env.EXECUTOR_FROM_ADDRESS ??
            "0x0000000000000000000000000000000000000000",
        });
        const points: WhatIfPoint[] = await simulator.run();
        if (points.length > 0) {
          WhatIfSimulator.formatHeatmap(points).forEach((line) =>
            console.log("  ", line)
          );
        }
      } catch (err) {
        console.warn("[Cycle %d] What-If 模拟跳过:", err);
      }
    }
    console.log(
      "[Cycle %d] 本轮策略周期结束：不满足执行条件（仅记录状态，不执行跨链）。",
      cycle
    );
    return;
  }

  if (!quote) {
    console.log(
      "[Cycle %d] 已发现候选迁移机会，但本轮报价不可用，因此继续保持监控，不进入执行阶段。",
      cycle
    );
    return;
  }

  if (!autoExecute) {
    console.log(
      "[Cycle %d] 当前为监控建议模式：已发现可执行机会，但默认不会自动跨链，等待手动触发。",
      cycle
    );
    return;
  }

  const minReceiveAmountWei = BigInt(quote.estimate.toAmountMin);
  instruction.minReceiveAmountWei = minReceiveAmountWei;

  console.log(
    `\n[Cycle ${cycle}] 执行官开始组装跨链 Zap（演示环境为模拟执行）...`
  );
  const result = await executor.execute(instruction, quote);

  console.log("[Cycle %d] 执行结果：", cycle, result);
}

async function main() {
  console.log("=== OmniYield 多智能体跨链执行监控 ===");
  console.log("LIFI_MOCK =", process.env.LIFI_MOCK ?? "true (默认启用模拟)");
  console.log("AUTO_EXECUTE =", process.env.AUTO_EXECUTE ?? "false (默认仅监控与建议)");
  console.log(
    "TARGET_POOL_MODE =",
    config.poolMode,
    `(${config.poolMode === "headMining" ? "抢头矿-优先最短时间" : "成本摊销-优先最低费用"})`
  );
  console.log(
    "支持链: Ethereum(1), Polygon(137), Arbitrum(42161), Optimism(10), BSC(56), Avalanche(43114), Base(8453), Solana(1151111081099710)"
  );

  const flowMonitor = new FlowMonitor();
  const runOnceMode = process.env.RUN_ONCE === "true";
  const intervalMsEnv = toNumberEnv(
    "MONITORING_INTERVAL_MS",
    config.monitoringIntervalMs
  );

  if (runOnceMode) {
    console.log("RUN_ONCE = true，仅执行单次策略周期。");
    await runOnce(1, flowMonitor);
    return;
  }

  console.log(
    "进入持续监控模式，监控间隔 = %d ms。",
    intervalMsEnv
  );

  let cycle = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    cycle += 1;
    console.log("\n=== 策略周期 #%d 开始 ===", cycle);
    try {
      await runOnce(cycle, flowMonitor);
    } catch (err) {
      // 在生产环境中，这里应接入结构化日志 & 告警系统
      console.error("[Cycle %d] 策略执行异常：", cycle, err);
    }
    console.log(
      "=== 策略周期 #%d 结束，%d ms 后进入下一轮 ===",
      cycle,
      intervalMsEnv
    );
    await sleep(intervalMsEnv);
  }
}

main().catch((err) => {
  console.error("主流程发生不可恢复错误:", err);
  process.exit(1);
});

