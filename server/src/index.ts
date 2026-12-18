import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import { ZodError } from "zod";
import { config } from "./config.js";
import { openDb, ensureAdmin } from "./db.js";
import {
  hashPassword,
  registerAuthHook,
  registerAuthRoutes,
  requireAdmin,
  requireAuth,
} from "./auth.js";
import { registerRoutes } from "./routes.js";
import { registerWs } from "./ws.js";
import { registerAdminRoutes } from "./admin.js";
import { registerAIProxyRoutes } from "./ai-proxy.js";
import { registerOidcRoutes } from "./oidc.js";

/** A Fastify error carrying a status code and a serializable payload. */
export interface HttpError extends Error {
  statusCode: number;
  payload: object;
}

declare module "fastify" {
  interface FastifyInstance {
    /** Create a throwable HTTP error: `throw app.httpErrors.create(404, { error: "not_found" })`. */
    httpErrors: { create(status: number, payload: object): HttpError };
  }
}

function makeHttpError(status: number, payload: object): HttpError {
  const e = new Error("http_error") as HttpError;
  e.statusCode = status;
  e.payload = payload;
  return e;
}

export async function buildApp() {
  const app = Fastify({ logger: true, trustProxy: true, bodyLimit: 20 * 1024 * 1024 });
  await app.register(cors, { origin: true, credentials: true });
  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: 20 * 1024 * 1024 } });

  const db = openDb();
  app.decorate("db", db);
  app.decorate("httpErrors", { create: makeHttpError });
  await ensureAdmin(db, hashPassword);

  // Serialize thrown errors into the API's `{ error: "code" }` shape.
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: "invalid_input", issues: err.issues });
    }
    const status = (err as HttpError).statusCode ?? 500;
    const payload = (err as HttpError).payload ?? { error: "internal_error" };
    return reply.code(status).send(payload);
  });

  app.get("/api/health", async () => {
    let dbUp = false;
    try {
      dbUp = db.prepare("SELECT 1").get() != null;
    } catch {
      dbUp = false;
    }
    return {
      ok: dbUp,
      db: dbUp ? "up" : "down",
      version: config.version,
      port: config.port,
      uptime: process.uptime(),
    };
  });

  const runtimeMode: "desktop" | "docker" | "web" =
    process.env.PUBSCRIPT_DOCKER === "1" || existsSync("/.dockerenv")
      ? "docker"
      : process.env.PUBSCRIPT_DESKTOP === "1" ||
          (process.env.PUBSCRIPT_WEB_DIST ?? "").startsWith("/opt/pubscript") ||
          (process.argv[1] ?? "").includes("/opt/pubscript/")
        ? "desktop"
        : "web";

  const isIsolatedConfig = Boolean(process.env.PUBSCRIPT_CONFIG_DIR || process.env.VITEST);
  const sysConfigDir =
    process.env.PUBSCRIPT_CONFIG_DIR ||
    (process.env.VITEST
      ? join(tmpdir(), `pubscript-test-config-${process.pid}`)
      : join(homedir(), ".config", "pubscript"));
  const sysConfigPath = join(sysConfigDir, "server.json");
  const autostartDir = isIsolatedConfig
    ? join(sysConfigDir, "autostart")
    : join(homedir(), ".config", "autostart");
  const autostartDesktopPath = join(autostartDir, "pubscript-server.desktop");
  const systemdUserDir = isIsolatedConfig
    ? join(sysConfigDir, "systemd", "user")
    : join(homedir(), ".config", "systemd", "user");
  const systemdServicePath = join(systemdUserDir, "pubscript-server.service");

  const defaultProjectDir = join(homedir(), "Documents", "PubScript");

  function expandTilde(inputPath: string): string {
    const trimmed = inputPath.trim();
    if (!trimmed) return defaultProjectDir;
    if (trimmed === "~") return homedir();
    if (trimmed.startsWith("~/")) return join(homedir(), trimmed.slice(2));
    return resolve(trimmed);
  }

  interface PersistedServerSysConfig {
    enabled: boolean;
    host: string;
    allowedHosts: string;
    port: number;
    webPort: number;
    startOnBoot: boolean;
    projectDirectory: string;
  }

  let secondaryWebServer: HttpServer | null = null;
  let activeWebPort: number = 5173;
  let activeBindHost: string = "127.0.0.1";

  function extractHostname(entry: string): string {
    let s = entry.trim().toLowerCase();
    if (!s) return "";
    s = s.replace(/^[a-z]+:\/\//, "");
    s = s.split("/")[0] ?? "";
    if (!s.startsWith("[")) {
      s = s.split(":")[0] ?? "";
    }
    return s.trim();
  }

  function isRequestHostAllowed(rawHostHeader: string | undefined, allowedHostsRaw: string): boolean {
    if (!rawHostHeader) return true;
    const firstForwarded = rawHostHeader.split(",")[0]?.trim() ?? "";
    const reqHost = extractHostname(firstForwarded);
    if (!reqHost || reqHost === "localhost" || reqHost === "127.0.0.1" || reqHost === "::1" || reqHost === "[::1]") {
      return true;
    }
    const tokens = allowedHostsRaw
      .split(/[,\s]+/)
      .map((t) => extractHostname(t))
      .filter(Boolean);
    if (tokens.length === 0) return true;
    for (const token of tokens) {
      if (token === "*" || token === "0.0.0.0" || token === reqHost) {
        return true;
      }
      if (token.startsWith("*.")) {
        const suffix = token.slice(1); // ".domain.com"
        if (reqHost === token.slice(2) || reqHost.endsWith(suffix)) {
          return true;
        }
      } else if (token.startsWith(".")) {
        if (reqHost === token.slice(1) || reqHost.endsWith(token)) {
          return true;
        }
      }
    }
    return false;
  }

  function hasExternalAllowedHost(allowedHostsRaw: string): boolean {
    const tokens = allowedHostsRaw
      .split(/[,\s]+/)
      .map((t) => extractHostname(t))
      .filter(Boolean);
    return tokens.some(
      (t) => t !== "localhost" && t !== "127.0.0.1" && t !== "::1" && t !== "[::1]",
    );
  }

  function defaultAllowedHosts(): string {
    const fromEnv = process.env.PUBSCRIPT_ALLOWED_HOSTS?.trim();
    if (fromEnv) return fromEnv;
    if (runtimeMode === "docker") return "*";
    const originHost = extractHostname(process.env.PUBSCRIPT_ORIGIN ?? "");
    if (
      originHost &&
      originHost !== "localhost" &&
      originHost !== "127.0.0.1" &&
      originHost !== "::1" &&
      originHost !== "[::1]"
    ) {
      return `localhost, 127.0.0.1, ${originHost}`;
    }
    return "localhost, 127.0.0.1";
  }

  function loadPersistedServerSysConfig(): PersistedServerSysConfig {
    const fallbackAllowed = defaultAllowedHosts();
    try {
      if (existsSync(sysConfigPath)) {
        const raw = JSON.parse(readFileSync(sysConfigPath, "utf8")) as Partial<PersistedServerSysConfig>;
        const allowedHosts =
          typeof raw.allowedHosts === "string" && raw.allowedHosts.trim()
            ? raw.allowedHosts.trim()
            : fallbackAllowed;
        const rawHost =
          typeof raw.host === "string" && raw.host.trim()
            ? raw.host.trim()
            : "127.0.0.1";
        return {
          enabled: typeof raw.enabled === "boolean" ? raw.enabled : true,
          host:
            rawHost === "127.0.0.1" && hasExternalAllowedHost(allowedHosts)
              ? "0.0.0.0"
              : rawHost,
          allowedHosts,
          port:
            typeof raw.port === "number" && raw.port >= 1024 && raw.port <= 65535
              ? raw.port
              : config.port,
          webPort:
            typeof raw.webPort === "number" && raw.webPort >= 1024 && raw.webPort <= 65535
              ? raw.webPort
              : 5173,
          startOnBoot:
            typeof raw.startOnBoot === "boolean"
              ? raw.startOnBoot
              : existsSync(autostartDesktopPath) || existsSync(systemdServicePath),
          projectDirectory:
            typeof raw.projectDirectory === "string" && raw.projectDirectory.trim()
              ? raw.projectDirectory.trim()
              : defaultProjectDir,
        };
      }
    } catch {
      /* ignore malformed config */
    }
    return {
      enabled: true,
      host: runtimeMode === "docker" ? "0.0.0.0" : "127.0.0.1",
      allowedHosts: fallbackAllowed,
      port: config.port,
      webPort: 5173,
      startOnBoot: existsSync(autostartDesktopPath) || existsSync(systemdServicePath),
      projectDirectory: defaultProjectDir,
    };
  }

  app.addHook("onRequest", async (req, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "SAMEORIGIN");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

    const ua = String(req.headers["user-agent"] ?? "");
    const chMobile = String(req.headers["sec-ch-ua-mobile"] ?? "");
    const isMobile =
      chMobile === "?1" ||
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
    reply.header("X-PubScript-Client", isMobile ? "mobile" : "desktop");
    reply.setCookie("ps_client_device", isMobile ? "mobile" : "desktop", {
      path: "/",
      httpOnly: false,
      sameSite: "lax",
    });

    const cfg = loadPersistedServerSysConfig();
    const forwardedHost = (req.headers["x-forwarded-host"] as string | undefined) || req.headers.host;
    if (!isRequestHostAllowed(forwardedHost, cfg.allowedHosts)) {
      return reply.code(403).send({
        error: "host_not_allowed",
        message: `Host "${forwardedHost ?? ""}" is not in Allowed Hosts. Add your domain or 0.0.0.0 in Settings → Server & System.`,
      });
    }
  });

  async function bindSecondaryWebPort(
    targetWebPort: number,
    targetHost: string,
    enabled: boolean,
  ): Promise<number> {
    activeWebPort = targetWebPort;
    activeBindHost = targetHost || "127.0.0.1";
    if (secondaryWebServer) {
      await new Promise<void>((res) => secondaryWebServer!.close(() => res()));
      secondaryWebServer = null;
    }
    if (!enabled || targetWebPort === config.port) {
      return targetWebPort;
    }
    return await new Promise<number>((res) => {
      const srv = createServer((req, reply) => {
        app.server.emit("request", req, reply);
      });
      srv.once("error", () => {
        // Port may already be served by Vite dev server (e.g. :5173); keep activeWebPort
        res(targetWebPort);
      });
      srv.listen(targetWebPort, activeBindHost, () => {
        secondaryWebServer = srv;
        res(targetWebPort);
      });
    });
  }

  function applySystemStartupFiles(cfg: PersistedServerSysConfig): boolean {
    try {
      mkdirSync(sysConfigDir, { recursive: true });
      writeFileSync(sysConfigPath, JSON.stringify(cfg, null, 2), "utf8");
      try {
        mkdirSync(expandTilde(cfg.projectDirectory), { recursive: true });
      } catch {
        /* ignore if read-only */
      }

      const dataDir = join(homedir(), ".local", "share", "pubscript");
      const dbFile = join(dataDir, "pubscript.sqlite");
      const optServerEntry = "/opt/pubscript/server/dist/server.mjs";
      const localServerEntry = resolve(dirname(fileURLToPath(import.meta.url)), "index.ts");
      const execCmd = existsSync(optServerEntry)
        ? `/usr/bin/env PORT=${cfg.port} PUBSCRIPT_DB=${dbFile} PUBSCRIPT_WEB_DIST=/opt/pubscript/apps/web/dist PUBSCRIPT_DESKTOP=1 node ${optServerEntry}`
        : `/usr/bin/env PORT=${cfg.port} PUBSCRIPT_DB=${dbFile} PUBSCRIPT_DESKTOP=1 node --import tsx ${localServerEntry}`;

      if (cfg.startOnBoot) {
        mkdirSync(autostartDir, { recursive: true });
        const desktopContent = [
          "[Desktop Entry]",
          "Type=Application",
          "Name=PubScript Server",
          "Comment=PubScript Background API & Manuscript Server",
          `Exec=${execCmd}`,
          "Icon=pubscript",
          "Terminal=false",
          "Hidden=false",
          "X-GNOME-Autostart-enabled=true",
          "",
        ].join("\n");
        writeFileSync(autostartDesktopPath, desktopContent, "utf8");

        mkdirSync(systemdUserDir, { recursive: true });
        const serviceContent = [
          "[Unit]",
          "Description=PubScript Local Writing Studio Server",
          "After=network.target",
          "",
          "[Service]",
          "Type=simple",
          `Environment=PORT=${cfg.port}`,
          `Environment=PUBSCRIPT_DB=${dbFile}`,
          "Environment=PUBSCRIPT_WEB_DIST=/opt/pubscript/apps/web/dist",
          "Environment=PUBSCRIPT_DESKTOP=1",
          `ExecStart=${existsSync(optServerEntry) ? `/usr/bin/node ${optServerEntry}` : `/usr/bin/node --import tsx ${localServerEntry}`}`,
          "Restart=always",
          "RestartSec=2",
          "",
          "[Install]",
          "WantedBy=default.target",
          "",
        ].join("\n");
        writeFileSync(systemdServicePath, serviceContent, "utf8");
        if (!isIsolatedConfig) {
          try {
            execFileSync("systemctl", ["--user", "daemon-reload"], { stdio: "ignore" });
            execFileSync("systemctl", ["--user", "enable", "pubscript-server.service"], {
              stdio: "ignore",
            });
          } catch {
            /* systemctl --user optional when XDG autostart is used */
          }
        }
      } else {
        if (existsSync(autostartDesktopPath)) {
          rmSync(autostartDesktopPath, { force: true });
        }
        if (!isIsolatedConfig) {
          try {
            execFileSync("systemctl", ["--user", "disable", "pubscript-server.service"], {
              stdio: "ignore",
            });
          } catch {
            /* ignore */
          }
        }
        if (existsSync(systemdServicePath)) {
          rmSync(systemdServicePath, { force: true });
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  const aboutInfo = (() => {
    let version = process.env.PUBSCRIPT_VERSION || config.version;
    try {
      const pkgPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../package.json");
      if (existsSync(pkgPath)) {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: string };
        if (pkg.version) version = pkg.version;
      }
    } catch {
      /* fallback */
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
      runtimeMode,
      nodeVersion: process.version,
    };
  })();

  app.get("/api/system/about", async () => {
    return {
      ok: true,
      ...aboutInfo,
    };
  });

  app.get("/api/system/server-config", async (req) => {
    requireAuth(req);
    const persisted = loadPersistedServerSysConfig();
    const isMobileClient =
      String(req.headers["sec-ch-ua-mobile"] ?? "") === "?1" ||
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
        String(req.headers["user-agent"] ?? ""),
      );
    return {
      ok: true,
      runtimeMode,
      enabled: persisted.enabled,
      host: persisted.host,
      activeHost: activeBindHost || persisted.host,
      allowedHosts: persisted.allowedHosts,
      port: persisted.port,
      activePort: config.port,
      webPort: persisted.webPort,
      activeWebPort: activeWebPort || persisted.webPort,
      startOnBoot: persisted.startOnBoot,
      projectDirectory: persisted.projectDirectory,
      autostartPath: autostartDesktopPath,
      systemdServicePath,
      isMobileClient,
    };
  });

  // Host-side AI proxy (streaming SSE + non-streaming fallback + model discovery)
  // so remote/mobile browsers and local sessions can talk to Ollama / llama.cpp /
  // LM Studio / OpenAI-compatible / Anthropic / Google endpoints without CORS or
  // remote-localhost errors.
  registerAIProxyRoutes(app);
  registerOidcRoutes(app, sysConfigDir);

  app.post("/api/system/server-config", async (req, reply) => {
    const ip = req.ip ?? "";
    const isLoopback = ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
    if (runtimeMode === "desktop" && isLoopback) {
      requireAuth(req);
    } else {
      requireAdmin(req);
    }
    const body = (req.body ?? {}) as Partial<PersistedServerSysConfig>;
    const current = loadPersistedServerSysConfig();
    const nextPort =
      typeof body.port === "number" ? Math.trunc(body.port) : current.port;
    if (!Number.isFinite(nextPort) || nextPort < 1024 || nextPort > 65535) {
      return reply.code(400).send({ error: "invalid_port" });
    }
    const nextWebPort =
      typeof body.webPort === "number" ? Math.trunc(body.webPort) : current.webPort;
    if (!Number.isFinite(nextWebPort) || nextWebPort < 1024 || nextWebPort > 65535) {
      return reply.code(400).send({ error: "invalid_web_port" });
    }
    const nextHost =
      typeof body.host === "string" && body.host.trim()
        ? body.host.trim()
        : current.host;
    const nextAllowedHosts =
      typeof body.allowedHosts === "string" && body.allowedHosts.trim()
        ? body.allowedHosts.trim()
        : current.allowedHosts;
    const nextProjectDir =
      typeof body.projectDirectory === "string" && body.projectDirectory.trim()
        ? body.projectDirectory.trim()
        : current.projectDirectory;
    const next: PersistedServerSysConfig = {
      enabled: typeof body.enabled === "boolean" ? body.enabled : current.enabled,
      host: nextHost,
      allowedHosts: nextAllowedHosts,
      port: nextPort,
      webPort: nextWebPort,
      startOnBoot:
        typeof body.startOnBoot === "boolean" ? body.startOnBoot : current.startOnBoot,
      projectDirectory: nextProjectDir,
    };
    const configured = applySystemStartupFiles(next);
    const boundWebPort = await bindSecondaryWebPort(next.webPort, next.host, next.enabled);
    return {
      ok: true,
      enabled: next.enabled,
      host: next.host,
      activeHost: activeBindHost,
      allowedHosts: next.allowedHosts,
      port: next.port,
      activePort: config.port,
      webPort: next.webPort,
      activeWebPort: boundWebPort,
      startOnBoot: next.startOnBoot,
      projectDirectory: next.projectDirectory,
      autostartConfigured: configured,
      autostartPath: autostartDesktopPath,
      systemdServicePath,
    };
  });

  app.get("/api/system/list-dirs", async (req) => {
    requireAuth(req);
    const query = (req.query ?? {}) as { path?: string };
    const rawTarget = query.path ? expandTilde(query.path) : homedir();
    const target = existsSync(rawTarget) ? rawTarget : homedir();
    const parentPath = dirname(target);
    const directories: { name: string; path: string }[] = [];
    try {
      const entries = readdirSync(target, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        try {
          const full = join(target, entry.name);
          if (entry.isDirectory() || (entry.isSymbolicLink() && statSync(full).isDirectory())) {
            directories.push({ name: entry.name, path: full });
          }
        } catch {
          /* skip unreadable entry */
        }
      }
      directories.sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      /* ignore */
    }
    return {
      ok: true,
      currentPath: target,
      parentPath: parentPath !== target ? parentPath : null,
      homePath: homedir(),
      directories,
    };
  });

  app.post("/api/system/save-export", async (req, reply) => {
    requireAuth(req);
    const body = (req.body ?? {}) as {
      directory?: string;
      fileName?: string;
      base64Data?: string;
    };
    const safeName = basename((body.fileName ?? "").trim());
    if (!safeName) {
      return reply.code(400).send({ error: "invalid_file_name" });
    }
    if (typeof body.base64Data !== "string") {
      return reply.code(400).send({ error: "missing_data" });
    }
    const targetDir = expandTilde(
      body.directory?.trim() || loadPersistedServerSysConfig().projectDirectory,
    );
    try {
      mkdirSync(targetDir, { recursive: true });
      const fullPath = join(targetDir, safeName);
      const buf = Buffer.from(body.base64Data, "base64");
      writeFileSync(fullPath, buf);
      return { ok: true, savedPath: fullPath };
    } catch (err) {
      return reply.code(500).send({
        error: "save_failed",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // --- Host-shared settings & host file import (Issue #14) ---
  const hostSettingsPath = join(sysConfigDir, "host-settings.json");
  const IMPORTABLE_EXTS = new Set([
    ".md",
    ".markdown",
    ".txt",
    ".docx",
    ".epub",
    ".html",
    ".htm",
    ".rtf",
    ".odt",
    ".json",
  ]);
  const MAX_HOST_IMPORT_BYTES = 25 * 1024 * 1024;

  interface PersistedHostSettings {
    shareWithClients: boolean;
    allowLocalAI: boolean;
    allowLocalFiles: boolean;
    updatedAt: string | null;
    general?: Record<string, unknown>;
    ai?: Record<string, unknown>;
  }

  function loadPersistedHostSettings(): PersistedHostSettings {
    try {
      if (existsSync(hostSettingsPath)) {
        const raw = JSON.parse(readFileSync(hostSettingsPath, "utf8")) as Partial<PersistedHostSettings>;
        return {
          shareWithClients: typeof raw.shareWithClients === "boolean" ? raw.shareWithClients : true,
          allowLocalAI: typeof raw.allowLocalAI === "boolean" ? raw.allowLocalAI : false,
          allowLocalFiles: typeof raw.allowLocalFiles === "boolean" ? raw.allowLocalFiles : false,
          updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
          ...(raw.general && typeof raw.general === "object" ? { general: raw.general } : {}),
          ...(raw.ai && typeof raw.ai === "object" ? { ai: raw.ai } : {}),
        };
      }
    } catch {
      /* ignore malformed host settings */
    }
    return {
      shareWithClients: true,
      allowLocalAI: false,
      allowLocalFiles: false,
      updatedAt: null,
    };
  }

  app.get("/api/system/host-settings", async (req) => {
    requireAuth(req);
    const persisted = loadPersistedHostSettings();
    return {
      ok: true,
      runtimeMode,
      shareWithClients: persisted.shareWithClients,
      allowLocalAI: persisted.allowLocalAI,
      allowLocalFiles: persisted.allowLocalFiles,
      updatedAt: persisted.updatedAt,
      general: persisted.shareWithClients ? (persisted.general ?? null) : null,
      ai: persisted.shareWithClients ? (persisted.ai ?? null) : null,
    };
  });

  app.post("/api/system/host-settings", async (req, reply) => {
    requireAdmin(req);
    const body = (req.body ?? {}) as Partial<PersistedHostSettings>;
    const current = loadPersistedHostSettings();
    const next: PersistedHostSettings = {
      shareWithClients:
        typeof body.shareWithClients === "boolean"
          ? body.shareWithClients
          : current.shareWithClients,
      allowLocalAI:
        typeof body.allowLocalAI === "boolean"
          ? body.allowLocalAI
          : current.allowLocalAI,
      allowLocalFiles:
        typeof body.allowLocalFiles === "boolean"
          ? body.allowLocalFiles
          : current.allowLocalFiles,
      updatedAt: new Date().toISOString(),
      ...(body.general && typeof body.general === "object"
        ? { general: body.general }
        : current.general
          ? { general: current.general }
          : {}),
      ...(body.ai && typeof body.ai === "object"
        ? { ai: body.ai }
        : current.ai
          ? { ai: current.ai }
          : {}),
    };
    try {
      mkdirSync(sysConfigDir, { recursive: true });
      writeFileSync(hostSettingsPath, JSON.stringify(next, null, 2), "utf8");
      return {
        ok: true,
        runtimeMode,
        shareWithClients: next.shareWithClients,
        allowLocalAI: next.allowLocalAI,
        allowLocalFiles: next.allowLocalFiles,
        updatedAt: next.updatedAt,
      };
    } catch (err) {
      return reply.code(500).send({
        error: "save_host_settings_failed",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get("/api/system/list-files", async (req) => {
    requireAuth(req);
    const query = (req.query ?? {}) as { path?: string };
    const defaultDir = expandTilde(loadPersistedServerSysConfig().projectDirectory);
    const rawTarget = query.path?.trim()
      ? expandTilde(query.path.trim())
      : existsSync(defaultDir)
        ? defaultDir
        : homedir();
    const target = existsSync(rawTarget) ? rawTarget : homedir();
    const parentPath = dirname(target);
    const directories: { name: string; path: string }[] = [];
    const files: { name: string; path: string; size: number; ext: string }[] = [];
    try {
      const entries = readdirSync(target, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        try {
          const full = join(target, entry.name);
          const st = statSync(full);
          if (st.isDirectory()) {
            directories.push({ name: entry.name, path: full });
          } else if (st.isFile()) {
            const ext = extname(entry.name).toLowerCase();
            if (IMPORTABLE_EXTS.has(ext)) {
              files.push({ name: entry.name, path: full, size: st.size, ext });
            }
          }
        } catch {
          /* skip unreadable entry */
        }
      }
      directories.sort((a, b) => a.name.localeCompare(b.name));
      files.sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      /* ignore */
    }
    return {
      ok: true,
      currentPath: target,
      parentPath: parentPath !== target ? parentPath : null,
      homePath: homedir(),
      directories,
      files,
    };
  });

  app.post("/api/system/read-import-file", async (req, reply) => {
    requireAuth(req);
    const body = (req.body ?? {}) as { path?: string };
    const rawPath = (body.path ?? "").trim();
    if (!rawPath) {
      return reply.code(400).send({ error: "missing_path" });
    }
    const targetPath = expandTilde(rawPath);
    if (!existsSync(targetPath)) {
      return reply.code(404).send({ error: "file_not_found" });
    }
    try {
      const st = statSync(targetPath);
      if (!st.isFile()) {
        return reply.code(400).send({ error: "not_a_file" });
      }
      if (st.size > MAX_HOST_IMPORT_BYTES) {
        return reply.code(413).send({ error: "file_too_large" });
      }
      const buf = readFileSync(targetPath);
      return {
        ok: true,
        fileName: basename(targetPath),
        size: st.size,
        base64Data: buf.toString("base64"),
      };
    } catch (err) {
      return reply.code(500).send({
        error: "read_failed",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  registerAuthHook(app);
  registerAuthRoutes(app);
  registerRoutes(app);
  registerAdminRoutes(app);
  registerWs(app);

  // Serve the built web app when apps/web/dist (or PUBSCRIPT_WEB_DIST) is present
  const here = dirname(fileURLToPath(import.meta.url));
  const webRoot =
    process.env.PUBSCRIPT_WEB_DIST || resolve(here, "../../apps/web/dist");
  if (existsSync(webRoot) && existsSync(resolve(webRoot, "index.html"))) {
    const resolvedWebRoot = resolve(webRoot);
    await app.register(fastifyStatic, {
      root: resolvedWebRoot,
      prefix: "/",
      wildcard: false,
    });
    app.setNotFoundHandler((req, reply) => {
      if (
        req.method === "GET" &&
        !req.url.startsWith("/api/") &&
        !req.url.startsWith("/ws")
      ) {
        const cleanPath = decodeURIComponent((req.url.split("?")[0] ?? "/").replace(/^\/+/, ""));
        if (cleanPath && !cleanPath.includes("..")) {
          const candidate = resolve(resolvedWebRoot, cleanPath);
          if (
            candidate.startsWith(resolvedWebRoot) &&
            existsSync(candidate) &&
            statSync(candidate).isFile()
          ) {
            return reply.sendFile(cleanPath);
          }
        }
        if (cleanPath.startsWith("assets/")) {
          return reply.code(404).send({ error: "asset_not_found" });
        }
        return reply.sendFile("index.html");
      }
      return reply.code(404).send({ error: "not_found" });
    });
  }

  app.addHook("onClose", async () => {
    if (secondaryWebServer) {
      await new Promise<void>((res) => secondaryWebServer!.close(() => res()));
      secondaryWebServer = null;
    }
  });

  if (
    process.argv[1] !== undefined &&
    fileURLToPath(import.meta.url) === process.argv[1]
  ) {
    const persisted = loadPersistedServerSysConfig();
    void bindSecondaryWebPort(persisted.webPort, persisted.host, persisted.enabled);
  }

  return app;
}

export async function start() {
  const app = await buildApp();
  await app.listen({ port: config.port, host: "0.0.0.0" });
  return app;
}

// Auto-boot only when this file is the CLI entry point (pnpm dev / start),
// not when imported by tests (vitest) — otherwise start() would try to bind
// the port and tear the test process down.
const invokedDirectly =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (invokedDirectly) {
  start().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
