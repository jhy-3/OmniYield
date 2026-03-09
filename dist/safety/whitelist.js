"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isContractWhitelisted = exports.loadWhitelist = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const config_1 = require("../config");
let cachedWhitelist = null;
const loadWhitelist = () => {
    if (cachedWhitelist)
        return cachedWhitelist;
    const resolved = path_1.default.resolve(process.cwd(), config_1.config.whitelistPath);
    const content = fs_1.default.readFileSync(resolved, "utf8");
    const parsed = JSON.parse(content);
    cachedWhitelist = parsed;
    return parsed;
};
exports.loadWhitelist = loadWhitelist;
const isContractWhitelisted = (chainId, address) => {
    const wl = (0, exports.loadWhitelist)();
    const normalized = address.toLowerCase();
    return wl.allowedContracts.some((c) => c.chainId === chainId && c.address.toLowerCase() === normalized);
};
exports.isContractWhitelisted = isContractWhitelisted;
