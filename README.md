# OmniYield

OmniYield is a multi-agent cross-chain yield monitoring and execution framework built around three layers:

- Decision layer for baseline selection, target evaluation, and risk gating
- MCP integration layer for LI.FI tool calling with REST fallback
- Execution preview layer for manual quotes, route ranking, readiness checks, and Zap simulation

This repository now includes an English-first dashboard experience and a more robust opportunity-selection model for stablecoin strategies.

## What Changed In This Version

- Conservative baseline pool selection instead of using raw highest-APY pools as anchors
- Separate rules for baseline pools and actionable target pools
- Outlier suppression for extreme APY pools with weak TVL or heavy reward dependence
- Manual LI.FI quote generation with route comparison and break-even analysis
- Root-level environment fallback for dashboard-side server code
- Bridge-only fallback preview when full yield Zap calls are unavailable
- Full English dashboard display text

## Architecture

- Monitoring and flow detection: src/services/defillama.ts, src/services/flowMonitor.ts, src/services/onchainData.ts
- Risk and decision logic: src/agents/riskAssessor.ts
- LI.FI integration: src/services/lifi.ts, src/services/mcpClient.ts, src/services/mcpHttpClient.ts
- Orchestration loop: src/index.ts
- Dashboard market model: dashboard/src/lib/market.ts
- Strategy narration: dashboard/src/lib/strategyNarrator.ts
- Execution preview API: dashboard/src/app/api/execute/route.ts

## Dashboard

Run the dashboard locally:

```bash
cd dashboard
npm install
npm run dev
```

Open http://localhost:3000 to view:

- Global Status Bar
- Deep On-Chain Radar
- Agent Brain Terminal
- Execution Zap Panel

## Root Service

Run the backend demo flow:

```bash
npm install
npm run dev
```

The current implementation is demo-oriented and defaults to safe preview behavior rather than automatic trade broadcasting.

## Environment Notes

- LI.FI MCP is used first and falls back to REST if needed.
- The dashboard can load root-level environment variables for server-side preview generation.
- Yield Zap behavior depends on TARGET_ZAP_* variables.
- Baseline and target selection thresholds are documented in .env.example.

## Documentation

- English overview: document/README.en.md
- Chinese overview: document/README.zh-CN.md
- English architecture guide: document/guide.en.md
- Chinese architecture guide: document/guide.zh-CN.md

