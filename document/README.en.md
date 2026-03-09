# OmniYield Documentation

OmniYield is a multi-agent cross-chain execution framework built around three layers: decision, MCP tool calling, and execution.

This version adds a more production-like monitoring flow for yield discovery:

- Conservative baseline pool selection for stablecoin strategies
- Separate eligibility rules for baseline pools and target pools
- Outlier suppression for extreme APY pools
- Manual LI.FI quote triggering with route comparison and break-even analysis
- Root-level environment fallback for dashboard server-side LI.FI and Zap settings
- Graceful bridge-only fallback when full yield Zap previews are unavailable
- Full English dashboard UI for demo and operator workflows

## Documents

- Chinese product overview: README.zh-CN.md
- Chinese architecture guide: guide.zh-CN.md
- English architecture guide: guide.en.md

## Quick Start

### Root service

```bash
npm install
npm run dev
```

### Dashboard

```bash
cd dashboard
npm install
npm run dev
```

Open http://localhost:3000 to view the dashboard.

## Core Modules

- Flow monitor: src/services/flowMonitor.ts and src/services/defillama.ts
- Yield universe and pool selection: src/services/onchainData.ts
- Risk evaluation: src/agents/riskAssessor.ts
- LI.FI integration: src/services/lifi.ts, src/services/mcpClient.ts, src/services/mcpHttpClient.ts
- Dashboard monitor model: dashboard/src/lib/market.ts
- Strategy analysis: dashboard/src/lib/strategyNarrator.ts
- Manual execution preview: dashboard/src/app/api/execute/route.ts and dashboard/src/lib/lifi.ts

## Notes

- The demo defaults to safe preview behavior and does not automatically broadcast trades.
- LI.FI MCP is used first, with REST fallback when necessary.
- Target Zap preview behavior depends on TARGET_ZAP_* configuration values.