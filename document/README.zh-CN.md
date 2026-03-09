## OmniYield Autonomous Agent（Decision + MCP + Execution）

OmniYield 是一个基于 “决策层 + MCP 调用层 + 执行层” 的多智能体跨链执行框架，实现了：

- 数据矿工 Agent：直接从链上 / 子图获取底层状态，输出标准化池子指标；
- DeFiLlama 流动监控：通过 DeFiLlama Yields API 获取收益池 TVL，检测跨池/跨协议资金转移；
- 决策层（Quant Risk Assessor）：基于真实收益（Real Yield）与 LI.FI 报价做 NPV 校验；
- MCP 调用层（LI.FI MCP Adapter）：通过 LI.FI MCP Server 调用 get-chains / get-quote（失败时回退 REST）；
- 执行层（Self-hosted Executor）：负责安全校验、状态轮询和交易执行编排。

当前实现以可演示性为主，默认启用 LI.FI Mock 模式，不会真实签名和广播交易。

---

## 仪表盘（Dashboard）

黑客松演示用的单页仪表盘，暗黑赛博极客风 + 玻璃拟物化：

```bash
cd dashboard && npm run dev
```

访问 http://localhost:3000 可查看：
- Global Status Bar：Data Indexer / Quant Risk / MCP Executor 状态
- Deep On-Chain Radar：流动性监测与风控评估（当前持仓、发现 Alpha）
- Agent Brain Terminal：AI 思维链终端（打字机效果日志）
- Execution Zap Panel：动态路由展示与 Init Zap 按钮（预留 LI.FI getContractCallsQuote 对接点）

---

## 支持链

| 链 | Chain ID | 原生代币 |
|----|----------|----------|
| Ethereum | 1 | ETH |
| Polygon | 137 | MATIC |
| Arbitrum | 42161 | ETH |
| Optimism | 10 | ETH |
| BSC | 56 | BNB |
| Avalanche | 43114 | AVAX |
| Base | 8453 | ETH |
| Solana | 1151111081099710 | SOL |

---

## 架构分层

- Flow Monitor：src/services/flowMonitor.ts + src/services/defillama.ts（DeFiLlama TVL 流动检测）
- Decision Layer：src/agents/riskAssessor.ts
- MCP Adapter Layer：src/services/mcpClient.ts + src/services/mcpHttpClient.ts + src/services/lifi.ts
- Execution Layer：src/agents/executor.ts
- Orchestration Layer：src/index.ts（持续监控循环）

---

## 目录结构（关键部分）

- src/chains.ts：支持链配置（Chain ID、原生代币、DeFiLlama 链名映射）
- src/config.ts：全局配置与安全参数（最大单次重平衡比例、滑点容忍度、轮询间隔、DeFiLlama 参数等）
- src/types.ts：核心类型定义（池子指标、决策结果、执行指令、执行状态等）
- src/services/defillama.ts：DeFiLlama 协议/收益池 API 与 TVL 快照
- src/services/flowMonitor.ts：跨池/跨协议流动检测
- src/services/onchainData.ts：链上 / 子图数据获取服务
- src/services/mcpClient.ts：MCP JSON-RPC stdio 客户端（通用）
- src/services/lifi.ts：LI.FI 访问层（优先 MCP 的 get-quote/get-chains，失败自动回退 REST）
- src/safety/whitelist.ts：合约地址白名单加载与校验
- src/safety/validators.ts：资金比例与白名单等安全边界校验
- src/agents/dataIndexer.ts：数据矿工 Agent
- src/agents/riskAssessor.ts：量化风控官 Agent
- src/agents/executor.ts：自托管执行官 Agent（演示环境为模拟执行）
- src/index.ts：多智能体编排入口（一次完整的跨链重平衡 Demo 流程）

---

## 本地运行 Demo

1. 安装依赖

```bash
npm install
```

2. 直接运行演示流程（默认使用 Mock LI.FI，不会真实发交易）

```bash
npm run dev
```

你将看到如下阶段性日志输出（包含 MCP 调用层）：

- [1] DeFiLlama 流动监控：拉取协议 TVL 快照并检测跨池/跨协议流动...
- [2] 数据矿工 Agent 正在拉取链上深层数据...
- [3] MCP 调用层正在获取 LI.FI 支持链列表...
- [4] 自托管执行官 Agent 正在向 LI.FI 获取报价...
- [5] 量化风控官 Agent 正在进行 NPV 校验...
- [6] 执行官开始组装跨链 Zap（演示环境为模拟执行）...

---

## 可配置环境变量（.env）

示例：

```bash
# 链与池配置
SOURCE_CHAIN_ID=1
TARGET_CHAIN_ID=137
SOURCE_PROTOCOL=aave-v3
TARGET_PROTOCOL=aave-v3
SOURCE_POOL_ADDRESS=0x...
TARGET_POOL_ADDRESS=0x...
SOURCE_TOKEN_SYMBOL=USDC
TARGET_TOKEN_SYMBOL=USDC
SOURCE_TOKEN_ADDRESS=0x...
TARGET_TOKEN_ADDRESS=0x...
TARGET_DEPOSIT_CONTRACT=0x...

# 策略与资金配置
NOTIONAL_USD=10000
DWELL_DAYS=7
TOKEN_DECIMALS=6

# 安全参数（可选，不配则使用默认值）
MAX_SINGLE_REBALANCE_RATIO=0.3
DEFAULT_SLIPPAGE_BPS=10
UTILIZATION_HIGH_RISK_THRESHOLD=0.85
NPV_SAFETY_FACTOR=2
MONITORING_INTERVAL_MS=60000

# DeFiLlama 流动监控（跨池/跨协议检测）
DEFILLAMA_API_BASE=https://api.llama.fi
DEFILLAMA_YIELDS_BASE=https://yields.llama.fi
DEFILLAMA_MIN_TRANSFER_USD=10000
DEFILLAMA_VOLUME_TOLERANCE_RATIO=0.15

# 目标池模式：headMining=抢头矿(优先最短时间)，costAveraging=成本摊销(优先最低费用)
TARGET_POOL_MODE=headMining
# 非执行周期运行 What-If 摩擦力热力图模拟
WHAT_IF_SIMULATOR_ENABLED=true

# LI.FI 相关
LIFI_API_URL=https://li.quest/v1
LIFI_MOCK=true

# LI.FI MCP Server（默认用官方托管，无需安装）
LIFI_MCP_ENABLED=true
LIFI_MCP_URL=https://mcp.li.quest/mcp
LIFI_MCP_QUOTE_TOOL=get-quote
LIFI_MCP_CHAINS_TOOL=get-chains
```

---

## 开启真实 LI.FI 报价（谨慎）

1. 在 .env 中设置：

```bash
LIFI_MOCK=false
LIFI_API_URL=https://li.quest/v1
```

2. 正确填写 SOURCE_* / TARGET_* / 代币与池子地址，并在 data/whitelist.json 中加入对应目标合约地址。

> 当前版本默认是 MCP 优先，REST 回退 策略：即便 MCP 进程启动异常，主流程仍可继续运行并通过 REST 请求拿到报价，避免执行循环中断。

---

## 黑客松要求对应关系

- AI agent autonomously executes strategy：src/index.ts 持续监控循环 + 自动策略决策；
- LI.FI in agentic execution loop：每个周期都会调用 LI.FI get-chains/get-quote；
- Use LI.FI MCP Server / skills / API：本项目实现了 LI.FI MCP Server 集成（src/services/mcpClient.ts + src/services/lifi.ts），并保留 API 回退路径；
- Decision + Execution：风控决策与执行分层，执行前有白名单和资金比例校验。