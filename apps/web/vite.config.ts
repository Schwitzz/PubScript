import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

function readBuildMeta() {
  let version = process.env.PUBSCRIPT_VERSION || "0.3.4";
  try {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, "../../package.json"), "utf8")) as {
      version?: string;
    };
    if (pkg.version) version = pkg.version;
  } catch {
    /* ignore */
  }
  let gitSha = process.env.PUBSCRIPT_GIT_SHA || "";
  let gitBranch = process.env.PUBSCRIPT_GIT_BRANCH || "";
  if (!gitSha) {
    try {
      gitSha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      gitSha = "unknown";
    }
  }
  if (!gitBranch) {
    try {
      gitBranch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      gitBranch = "unknown";
    }
  }
  return {
    version,
    gitSha,
    gitBranch,
    buildTime: process.env.PUBSCRIPT_BUILD_TIME || new Date().toISOString(),
  };
}

export default defineConfig({
  plugins: [react()],
  define: {
    __PUBSCRIPT_BUILD__: JSON.stringify(readBuildMeta()),
  },
  optimizeDeps: {
    exclude: [
      "@pubscript/core",
      "@pubscript/ai",
      "@pubscript/editor",
      "@pubscript/ui",
      "@pubscript/exporters",
    ],
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: false,
    allowedHosts: true,
    proxy: {
      "/api": {
        target: process.env.VITE_API_ORIGIN ?? "http://127.0.0.1:8081",
        changeOrigin: true,
      },
      "/ws": {
        target: process.env.VITE_WS_ORIGIN ?? "ws://127.0.0.1:8081",
        ws: true,
      },
    },
  },
  preview: {
    host: "0.0.0.0",
    port: 4173,
    allowedHosts: true,
  },
});
