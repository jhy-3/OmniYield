# OmniYield: Multi-Agent Cross-Chain Execution Framework Design

This design cleanly separates sensing, decision-making, and execution. Instead of relying on a single script driven by surface-level APY, OmniYield uses a Multi-Agent architecture with deep on-chain data and LI.FI SDK and MCP integrations to support safer autonomous cross-chain rebalancing.

---

## 1. System Architecture and Agent Roles

The system is composed of three independent agents plus a dedicated MCP calling layer. A state machine can coordinate data flow, validation, and execution.

### 1. Data Indexer Agent

- Purpose: bypass delayed aggregation APIs and fetch the real underlying protocol state in continuous monitoring mode.
- Production details:
  - Query The Graph subgraphs and protocol indexers through GraphQL or RPC.
  - Pull deep metrics on a fixed cadence, such as total borrows, total supply, live rates, 7-day TVL curves, and emission rates.
  - Support multi-chain and multi-pool configuration from local JSON or a database.
  - Normalize raw data into a shared PoolMetrics structure for backtesting and online risk decisions.

### 2. Quant Risk Assessor Agent

- Purpose: act as the decision core. It ignores headline APY and focuses on risk-adjusted real yield and migration friction.
- Key logic:
  - Utilization guardrails: reject targets with dangerously high utilization.
  - Real-yield extraction: remove token-emission distortion from nominal APY.
  - NPV checks: compare yield improvement against gas, bridge fees, and slippage with a safety factor.
  - Output: a boolean execute decision plus a structured rebalance instruction.

### 3. Self-Hosted Executor Agent

- Purpose: transform decision-layer intent into deterministic cross-chain transactions while keeping keys and strategy private in a self-hosted environment.
- Key logic:
  - Call LI.FI MCP Server, REST API, or Node.js SDK tools such as get-quote, get-chains, and getContractCallsQuote.
  - Fetch real fee, slippage, and route data for NPV verification.
  - Build a cross-chain Zap that withdraws, bridges, swaps, and deposits into the target protocol in one flow.
  - Sign and submit only after whitelist and static-parameter validation passes.

### 4. LI.FI MCP Simulation and Call Layer

- Purpose: treat MCP as a cross-chain sandbox rather than a simple pricing API.
- Key logic:
  - Native tool injection through MCP JSON-RPC schemas.
  - Route reasoning that chooses speed-first or cost-first strategies depending on the target pool profile.
  - What-if friction simulations at different order sizes during non-execution cycles.
  - Explainable fallbacks when MCP quotes fail or no safe route exists.

---

## 2. Cross-Chain Execution and State Management

- Contract calls: encode target protocol calldata and attach it to LI.FI contractCalls.
- Long polling and exception hooks:
  - Poll LI.FI status after transaction submission.
  - Persist normal completion states.
  - Stop the strategy cycle and emit alerts on partial fills, refunds, or abnormal route outcomes.

---

## 3. Security and Risk Boundaries

1. Whitelist every target contract address used in contractCalls.
2. Reject oversized single-cycle rebalances through static checks.
3. Cap slippage tightly and enforce minimum output expectations.

---

## 4. Continuous Monitoring and Discovery

1. Run the orchestration loop continuously instead of as a one-shot script.
2. Compare DeFiLlama TVL snapshots to detect cross-pool and cross-protocol capital rotation.
3. Cross-validate data sources and reject suspicious mismatches.
4. Optionally shorten monitoring intervals when protocol events become active.
5. Persist states, decisions, and outcomes for replay, audit, and backtesting.

---

## 5. Hackathon Mapping

1. Autonomous execution loop: implemented through a persistent monitoring cycle.
2. LI.FI in the decision and execution path: each cycle calls get-chains and get-quote, then feeds the results into risk checks.
3. LI.FI MCP Server, skills, and API usage: MCP-first architecture with API fallback retained.

---

## 6. Demo Storyline

1. The dashboard starts with capital earning yield on Polygon.
2. The Data Indexer discovers a higher-yield opportunity on another chain with healthy utilization.
3. MCP returns multiple routes with different speed and cost tradeoffs.
4. The agent reasons about whether time premium is justified.
5. The executor prepares a LI.FI-powered cross-chain Zap and updates the dashboard with the new allocation.