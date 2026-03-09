import fs from "fs";
import path from "path";
import { config } from "../config";

export interface WhitelistedContract {
  chainId: number;
  address: string;
  label?: string;
}

export interface WhitelistFile {
  allowedContracts: WhitelistedContract[];
}

let cachedWhitelist: WhitelistFile | null = null;

export const loadWhitelist = (): WhitelistFile => {
  if (cachedWhitelist) return cachedWhitelist;

  const resolved = path.resolve(process.cwd(), config.whitelistPath);
  const content = fs.readFileSync(resolved, "utf8");
  const parsed = JSON.parse(content) as WhitelistFile;

  cachedWhitelist = parsed;
  return parsed;
};

export const isContractWhitelisted = (
  chainId: number,
  address: string
): boolean => {
  const wl = loadWhitelist();
  const normalized = address.toLowerCase();
  return wl.allowedContracts.some(
    (c) => c.chainId === chainId && c.address.toLowerCase() === normalized
  );
};

