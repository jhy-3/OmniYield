"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.selectBestRoute = selectBestRoute;
exports.formatRouteDecisionCot = formatRouteDecisionCot;
const config_1 = require("../config");
const sumCostUsd = (q) => {
    const fee = (q.estimate.feeCosts ?? []).reduce((a, f) => a + (Number(f.amountUSD) || 0), 0);
    const gas = (q.estimate.gasCosts ?? []).reduce((a, g) => a + (Number(g.amountUSD) || 0), 0);
    return fee + gas;
};
/**
 * 多维路由博弈推演：根据目标池模式选择最优路线
 * - headMining（抢头矿）：优先 estimatedTransferTimeSeconds 最短
 * - costAveraging（成本摊销）：优先 gasCosts + feeCosts 总和最低
 */
function selectBestRoute(routes, poolMode) {
    const mode = poolMode ?? config_1.config.poolMode;
    if (!routes.length)
        return null;
    if (routes.length === 1)
        return routes[0];
    if (mode === "headMining") {
        const withTime = routes.filter((r) => r.estimate.estimatedTransferTimeSeconds != null &&
            Number.isFinite(r.estimate.estimatedTransferTimeSeconds));
        if (withTime.length > 0) {
            return withTime.reduce((a, b) => (a.estimate.estimatedTransferTimeSeconds ?? Infinity) <=
                (b.estimate.estimatedTransferTimeSeconds ?? Infinity)
                ? a
                : b);
        }
    }
    return routes.reduce((a, b) => sumCostUsd(a) <= sumCostUsd(b) ? a : b);
}
/**
 * 生成思维链（Chain of Thought）风格的决策说明
 */
function formatRouteDecisionCot(routes, selected) {
    const mode = config_1.config.poolMode;
    const costSelected = sumCostUsd(selected);
    const timeSelected = selected.estimate.estimatedTransferTimeSeconds;
    const timeMin = Math.min(...routes
        .map((r) => r.estimate.estimatedTransferTimeSeconds ?? Infinity)
        .filter(Number.isFinite));
    const costMin = Math.min(...routes.map(sumCostUsd));
    if (mode === "headMining" && timeSelected != null) {
        const timePremium = costSelected - costMin;
        return [
            "目标池 APY 处于高波动期，较长延迟可能导致收益率被稀释或遭遇三明治攻击。",
            `判定路线 ${selected.routeName ?? selected.id} 的时间溢价（约 $${timePremium.toFixed(2)}）远低于潜在收益流失。`,
            `**决策：采用 ${selected.routeName ?? selected.id} 的闪电跨链 Zap。**`,
        ].join(" ");
    }
    return [
        "目标池为长期稳定生息池，优先成本摊销。",
        `选择 ${selected.routeName ?? selected.id}，综合费用 $${costSelected.toFixed(2)} 最低。`,
        `**决策：采用成本最优路线。**`,
    ].join(" ");
}
