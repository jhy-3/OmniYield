# Guide Redirect

The full architecture guide has been moved into the unified documentation folder.

- Chinese guide: [document/guide.zh-CN.md](document/guide.zh-CN.md)
- English guide: [document/guide.en.md](document/guide.en.md)
- English overview: [document/README.en.md](document/README.en.md)
- Chinese overview: [document/README.zh-CN.md](document/README.zh-CN.md)

Use the files under document/ as the canonical documentation entry points.

## 四、持续监控与真实信息发现

为了让系统真正“看见”链上的实时风险与机会，而不是只跑一次性的脚本，本设计在工程上要求：

1. **常驻进程 / 监控循环：** 主编排入口以长期运行的循环形式存在（而非单次执行即退出），每个监控周期都会重新拉取链上状态、获取最新 LI.FI 报价，并重新做一轮 NPV 决策。
2. **DeFiLlama 流动监控（跨池/跨协议）：** 通过 DeFiLlama Yields API 获取收益池 TVL 数据，周期性比对协议×链 TVL 快照。在同一时间窗口内，若出现「A 池流入 + B 池流出」且金额相近，则识别为候选跨池/跨协议资金转移，可触发重平衡或告警。
3. **多源数据交叉验证：** 对同一协议池子，优先使用官方子图获取历史曲线与聚合指标；必要时回落到 RPC + 合约 ABI 直读（如 `getReserveData`）。当子图与链上原始数据明显不一致时，自动打上“可疑”标记并拒绝执行。
4. **事件驱动优化（可选）：** 在有条件时，可以监听特定协议的 Event（如 InterestRateUpdated/ReserveDataUpdated），在事件密集更新时缩短监控周期，在平稳时适当拉长，提高资源利用率。
5. **持久化存储与回放：** 所有监控周期内的池子状态、风控决策与执行结果，必须写入数据库（如 PostgreSQL / ClickHouse），以支持后续的策略回测、异常追踪与审计。

---

## 五、黑客松要求映射（LI.FI Vibeathon）

1. **Autonomous agent execution loop：** 由常驻策略循环驱动（非单次调用）。
2. **LI.FI 必须在决策与执行路径中出现：** 每轮都会调用 `get-chains` + `get-quote`，结果进入 NPV 风控计算。
3. **Use LI.FI MCP Server / Skills / API：** 本方案主路径使用 LI.FI MCP Server（支持官方托管 HTTP MCP，无需本地安装），且保留 API 回退能力，满足工程可用性与比赛可解释性。

---

## 六、黑客松终极演示场景设计（The "Wow Factor" Demo）

为了最大化展现 LI.FI 与 AI 结合的视觉冲击力与极客感，演示不应只是后台静默打印日志，而应是一场 **「人机协同与自治决策」** 的实盘秀。

**剧本设计：动态路由的机智切换**

1. **初始态：** 仪表盘显示 Agent 正在 Polygon 上通过 Aave 赚取 4% APY。
2. **机会出现：** 屏幕左侧的「数据矿工」面板突然闪烁红光，捕获到 Arbitrum 上某协议 APY 飙升至 18%，且资金利用率健康（60%）。
3. **MCP 推演介入：** 大屏幕实时打印 Agent 与 LI.FI MCP Server 的 JSON 交互。MCP 返回了两条路线：
   - 路线 A（某原生跨链桥）：费用 $1.0，用时 20 分钟；
   - 路线 B（Across 意图桥）：费用 $2.5，用时 1 分钟。
4. **自治博弈：** 终端打出 Agent 的思维链（Chain of Thought）：「目标池 APY 处于高波动期，20 分钟的延迟可能导致收益率被稀释或遭遇三明治攻击。判定路线 B 的时间溢价（$1.5）远低于潜在收益流失。**决策：采用路线 B 的闪电跨链 Zap。**」
5. **一键执行：** 调用 LI.FI Node.js SDK `getContractCallsQuote`，在 1 分钟内完成撤资、跨链与再质押，仪表盘饼图瞬间切换至 Arbitrum。