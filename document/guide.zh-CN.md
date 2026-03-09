# OmniYield：基于深层链上数据的多智能体跨链执行框架设计

本设计彻底解耦“感知、决策、执行”三大模块，摒弃单纯依赖表层 APY 的单体脚本，采用 “多智能体协作 (Multi-Agent) + 深层链上数据 + LI.FI SDK/MCP” 的架构，实现真正安全、自治的跨链资金重平衡。

---

## 一、系统架构与角色设计（多智能体工作流）

系统由三个独立运行的 Agent 组成，并新增独立的 MCP 调用层，通过状态机（如 LangGraph）进行数据与执行流转，互相校验。

### 1. 数据矿工（Data Indexer Agent）

- 设计逻辑：绕过有延迟的聚合 API，直接获取底层的真实物理状态，以长期持续监控模式运行。
- 设计细节（生产版）：
  - 通过 GraphQL 或 RPC 直接请求 The Graph 子图及协议官方提供的 Indexer/API；
  - 对于每个目标池，周期性（如每 30~60 秒）拉取深层指标：totalBorrows、totalSupply、实时利率、历史 7 天 TVL 曲线、代币释放速率（Emission Rate）；
  - 支持多池多链配置：从本地 JSON/数据库读取池子列表（协议名、链 ID、池地址、子图 URL、RPC URL 等）；
  - 将原始链上数据清洗、归一化为统一的 PoolMetrics 结构，形成连续的时间序列数据，用于策略回测与在线风控决策。

### 2. 量化风控官（Quant Risk Assessor Agent）

- 设计逻辑：系统的决策中枢。不看名义 APY，只计算风险调整后真实收益及跨链摩擦成本。
- 设计细节：
  - 利用率排查：计算资金利用率（totalBorrows / totalSupply）。若目标池利用率 > 85%，触发高风险警报，拒绝跨链；
  - 真实收益剥离：剔除协议代币无限增发带来的虚高 APY，计算纯基于手续费或稳定币的 Real Yield；
  - 净现值（NPV）计算：结合执行官提供的 LI.FI 报价，核对公式：(目标池 APY - 当前池 APY) × 资金量 × 预计驻留时间 > (跨链 Gas + 桥接费 + 滑点折损) × 安全系数；
  - 输出：布尔值（是否执行），以及包含具体资金量和目标智能合约地址的重平衡指令。

### 3. 自托管执行官（Self-hosted Executor Agent）

- 设计逻辑：挂载 LI.FI 工具链，将决策层的抽象意图转化为具体、确定性的链上跨链交易。部署在本地/自托管环境以保护私钥与策略隐私。
- 设计细节（生产版）：
  - 意图解析：调用注入到上下文的 LI.FI MCP Server / REST API / Node.js SDK 工具集（get-quote、get-chains、getContractCallsQuote），将自然语言/策略意图转换为结构化的跨链询价请求；
  - 真实报价接入：通过配置化的 LIFI_API_URL 与 LIFI_API_KEY，对接官方 REST API，拿到真实的费用、滑点与路由信息，并返回给风控官用于 NPV 校验；
  - 跨链 Zap 构建：接收执行指令后，调用 LI.FI Node.js SDK getContractCallsQuote 接口，将当前链提取、跨链路由、目标链兑换、目标智能合约存入整体打包为一笔交易；
  - 签名广播：使用安全隔离的钱包环境对未签名的 transactionRequest 进行签名并上链，执行前必须经过本地白名单与静态参数校验。

### 4. 深度推演与 MCP 调用层（LI.FI MCP Simulation & Call Layer）

- 设计逻辑：不把 MCP 仅视作查价 API，而是把 LI.FI MCP Server 转化为 Agent 的跨链沙盒，赋予模型理解复杂路由、权衡多维成本并推演全网流动性的能力。
- 设计细节（黑客松亮点版）：
  - 上下文注入与零胶水调用：通过 MCP JSON-RPC 将 get-quote 等工具的 JSON Schema 直接映射为模型函数；
  - 多维路由博弈推演：针对高波动短期池优先最短时间路线，针对长期稳定收益池优先最低综合成本路线；
  - What-If 摩擦力热力图模拟：在非执行周期对不同量级订单做虚拟询价，反哺风控；
  - 可解释性回退机制：若 MCP 询价失败或无安全路由，则写入明确诊断信息并回退到监控状态。

---

## 二、跨链执行与状态管理逻辑

- 复合合约调用（Contract Calls）：执行官根据目标协议 ABI 自动编码 calldata，并压入 LI.FI 的 contractCalls 数组中。
- 状态长轮询与异常钩子（Long Polling & Hooks）：
  - 交易发出后，进入监控模式，每 20 秒调用 LI.FI 的 /status 端点追踪 txHash；
  - 正常态：状态流转 PENDING -> DONE（COMPLETED），触发数据库更新；
  - 异常态：若遭遇目标链极端滑点或流动性枯竭，LI.FI 可能返回 PARTIAL 或 REFUNDED，此时立即终止当前策略周期并写入持久化日志。

---

## 三、安全与风险防范屏障

1. 合约地址白名单验证：所有 contractCalls 目标合约地址必须存在于本地 JSON 白名单中。
2. 静态参数校验：单次跨链重平衡资金量不得超过代理总管理资金池的特定比例。
3. 三明治攻击防御：严格限制最大滑点容忍度，硬编码最小接收量，并剔除流动性极差的底层 DEX 路由。

---

## 四、持续监控与真实信息发现

1. 常驻进程 / 监控循环：主编排入口长期运行，每个周期都会重新拉取链上状态、获取最新 LI.FI 报价并重新决策。
2. DeFiLlama 流动监控：周期性比对协议 × 链 TVL 快照，识别跨池/跨协议资金转移。
3. 多源数据交叉验证：优先使用官方子图，必要时回退到 RPC + ABI 直读。
4. 事件驱动优化：在事件密集更新时缩短监控周期，在平稳时适当拉长。
5. 持久化存储与回放：所有池子状态、风控决策与执行结果写入数据库，支撑回测、审计与异常追踪。

---

## 五、黑客松要求映射（LI.FI Vibeathon）

1. Autonomous agent execution loop：由常驻策略循环驱动。
2. LI.FI 在决策与执行路径中出现：每轮都会调用 get-chains + get-quote，结果进入 NPV 风控计算。
3. Use LI.FI MCP Server / Skills / API：主路径使用 LI.FI MCP Server，同时保留 API 回退能力。

---

## 六、黑客松终极演示场景设计（The Wow Factor Demo）

剧本设计：动态路由的机智切换。

1. 初始态：仪表盘显示 Agent 正在 Polygon 上通过 Aave 获取 4% APY。
2. 机会出现：数据矿工发现 Arbitrum 上某协议 APY 升至 18%，且利用率健康。
3. MCP 推演介入：MCP 返回两条路线，一条更便宜但更慢，一条更快但更贵。
4. 自治博弈：Agent 根据目标池时效性判断时间溢价是否值得支付。
5. 一键执行：调用 LI.FI Node.js SDK getContractCallsQuote，在一次流程中完成撤资、跨链和再存入。