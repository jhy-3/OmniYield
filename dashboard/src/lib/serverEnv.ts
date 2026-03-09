import "server-only";

import fs from "node:fs";
import path from "node:path";

let cachedRootEnv: Record<string, string> | null = null;

function stripWrappingQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}

function parseEnvFile(content: string): Record<string, string> {
  const parsed: Record<string, string> = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) continue;

    const key = line.slice(0, separatorIndex).trim();
    const value = stripWrappingQuotes(line.slice(separatorIndex + 1).trim());

    if (key) {
      parsed[key] = value;
    }
  }

  return parsed;
}

function loadRootEnv(): Record<string, string> {
  if (cachedRootEnv) {
    return cachedRootEnv;
  }

  const rootDir = path.resolve(process.cwd(), "..");
  const envFiles = [
    path.join(rootDir, ".env"),
    path.join(rootDir, ".env.local"),
  ];

  cachedRootEnv = envFiles.reduce<Record<string, string>>((acc, filePath) => {
    if (!fs.existsSync(filePath)) {
      return acc;
    }

    try {
      return { ...acc, ...parseEnvFile(fs.readFileSync(filePath, "utf8")) };
    } catch {
      return acc;
    }
  }, {});

  return cachedRootEnv;
}

export function getServerEnv(key: string, fallback = ""): string {
  const fromProcess = process.env[key]?.trim();
  if (fromProcess) {
    return fromProcess;
  }

  const fromRootEnv = loadRootEnv()[key]?.trim();
  if (fromRootEnv) {
    return fromRootEnv;
  }

  return fallback;
}

export function getServerNumberEnv(key: string, fallback: number): number {
  const raw = getServerEnv(key);
  if (!raw) {
    return fallback;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}