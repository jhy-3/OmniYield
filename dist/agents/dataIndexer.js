"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DataIndexerAgent = void 0;
const onchainData_1 = require("../services/onchainData");
class DataIndexerAgent {
    constructor(config) {
        this.config = config;
        this.service = new onchainData_1.OnchainDataService();
    }
    async run() {
        if (this.config.market.enabled) {
            return this.service.fetchMarketOpportunity(this.config);
        }
        const [sourcePool, targetPool] = await Promise.all([
            this.service.fetchPoolMetrics(this.config.sourcePool),
            this.service.fetchPoolMetrics(this.config.targetPool),
        ]);
        return {
            timestamp: Date.now(),
            sourcePool,
            targetPool,
            monitoredPools: [sourcePool, targetPool],
            universeSize: 2,
            discoveryMode: "configured",
        };
    }
}
exports.DataIndexerAgent = DataIndexerAgent;
