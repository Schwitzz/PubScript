/**
 * Environment-driven server configuration.
 *
 * All values are read from `process.env` at import time with sensible
 * defaults so the server and desktop app share the same canonical user data
 * directory (`~/.local/share/pubscript/pubscript.sqlite`).
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function readPackageVersion(): string {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    for (const rel of ["../../package.json", "../package.json"]) {
      const candidate = resolve(here, rel);
      if (existsSync(candidate)) {
        const pkg = JSON.parse(readFileSync(candidate, "utf8")) as { version?: string };
        if (pkg.version) return pkg.version;
      }
    }
  } catch {
    /* fallback */
  }
  return "0.3.5";
}

function env(key: string, fallback: string): string {
  const value = process.env[key];
  return value === undefined || value === "" ? fallback : value;
}

function envInt(key: string, fallback: number): number {
  const raw = process.env[key];
  if (raw === undefined || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function defaultDatabasePath(): string {
  if (process.env.VITEST || process.env.NODE_ENV === "test") {
    return ":memory:";
  }
  // In Docker container runtime, use /app/data/pubscript.sqlite if /app/data exists
  if (existsSync("/app/data")) {
    return "/app/data/pubscript.sqlite";
  }
  const dataHome = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return join(dataHome, "pubscript", "pubscript.sqlite");
}

export interface ServerConfig {
  /** Path to the SQLite database file. */
  dbPath: string;
  /** Port the HTTP server listens on. */
  port: number;
  /** Origin allowed for CORS. */
  origin: string;
  /** Email of the bootstrap admin user. */
  adminEmail: string;
  /** Session token TTL in seconds. */
  tokenTtl: number;
  /** Version string reported by /api/version. */
  version: string;
}

export const config: ServerConfig = {
  dbPath: env("PUBSCRIPT_DB", defaultDatabasePath()),
  port: envInt("PORT", 8080),
  origin: env("PUBSCRIPT_ORIGIN", "http://localhost:5173"),
  adminEmail: env("PUBSCRIPT_ADMIN_EMAIL", "admin@pubscript.local"),
  tokenTtl: envInt("PUBSCRIPT_TOKEN_TTL", 60 * 60 * 24 * 30),
  version: env("PUBSCRIPT_VERSION", readPackageVersion()),
};
