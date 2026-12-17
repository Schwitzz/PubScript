import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { ulid } from "ulid";
import { z } from "zod";
import {
  createSession,
  hashPassword,
  requireAdmin,
  setSessionCookie,
} from "./auth.js";
import type { UserRow } from "./mapping.js";

export interface OidcConfig {
  enabled: boolean;
  displayName: string;
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  autoProvision: boolean;
  redirectUri: string;
}

export interface OidcDiscoveryDoc {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
}

interface PendingOidcFlow {
  codeVerifier: string;
  nonce: string;
  redirectUri: string;
  createdAt: number;
}

const FLOW_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DISCOVERY_TTL_MS = 10 * 60 * 1000;

function base64Url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function sha256Base64Url(input: string): string {
  return base64Url(crypto.createHash("sha256").update(input, "utf8").digest());
}

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(padded, "base64").toString("utf8");
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function requestOrigin(req: FastifyRequest): string {
  const fwdProto = req.headers["x-forwarded-proto"];
  const proto =
    typeof fwdProto === "string" && fwdProto.trim()
      ? fwdProto.split(",")[0]!.trim()
      : req.protocol || "http";
  const fwdHost = req.headers["x-forwarded-host"];
  const host =
    typeof fwdHost === "string" && fwdHost.trim()
      ? fwdHost.split(",")[0]!.trim()
      : req.headers.host || "localhost:8081";
  return `${proto}://${host}`;
}

const oidcUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  displayName: z.string().trim().min(1).max(60).optional(),
  issuerUrl: z.string().trim().max(500).optional(),
  clientId: z.string().trim().max(256).optional(),
  clientSecret: z.string().max(512).optional(),
  clearClientSecret: z.boolean().optional(),
  scopes: z.string().trim().min(1).max(256).optional(),
  autoProvision: z.boolean().optional(),
  redirectUri: z.string().trim().max(500).optional(),
});

export function registerOidcRoutes(app: FastifyInstance, sysConfigDir: string): void {
  const oidcConfigPath = join(sysConfigDir, "oidc-config.json");
  const pendingFlows = new Map<string, PendingOidcFlow>();
  let discoveryCache: { issuer: string; doc: OidcDiscoveryDoc; fetchedAt: number } | null = null;

  function loadPersistedOidc(): Partial<OidcConfig> {
    try {
      if (existsSync(oidcConfigPath)) {
        return JSON.parse(readFileSync(oidcConfigPath, "utf8")) as Partial<OidcConfig>;
      }
    } catch {
      /* ignore malformed config */
    }
    return {};
  }

  function hasEnvOverrides(): boolean {
    return Boolean(
      process.env.PUBSCRIPT_OIDC_ENABLED !== undefined ||
        process.env.PUBSCRIPT_OIDC_ISSUER ||
        process.env.PUBSCRIPT_OIDC_CLIENT_ID,
    );
  }

  function getEffectiveConfig(): OidcConfig {
    const file = loadPersistedOidc();
    const envEnabled = process.env.PUBSCRIPT_OIDC_ENABLED;
    const enabled =
      envEnabled !== undefined
        ? envEnabled === "1" || envEnabled.toLowerCase() === "true"
        : Boolean(file.enabled);
    const envAutoProv = process.env.PUBSCRIPT_OIDC_AUTO_PROVISION;
    const autoProvision =
      envAutoProv !== undefined
        ? envAutoProv === "1" || envAutoProv.toLowerCase() === "true"
        : typeof file.autoProvision === "boolean"
          ? file.autoProvision
          : true;
    return {
      enabled,
      displayName:
        process.env.PUBSCRIPT_OIDC_DISPLAY_NAME?.trim() ||
        file.displayName?.trim() ||
        "PocketID",
      issuerUrl: (process.env.PUBSCRIPT_OIDC_ISSUER ?? file.issuerUrl ?? "").trim().replace(/\/+$/, ""),
      clientId: (process.env.PUBSCRIPT_OIDC_CLIENT_ID ?? file.clientId ?? "").trim(),
      clientSecret: (process.env.PUBSCRIPT_OIDC_CLIENT_SECRET ?? file.clientSecret ?? "").trim(),
      scopes:
        process.env.PUBSCRIPT_OIDC_SCOPES?.trim() ||
        file.scopes?.trim() ||
        "openid profile email",
      autoProvision,
      redirectUri: (process.env.PUBSCRIPT_OIDC_REDIRECT_URI ?? file.redirectUri ?? "").trim(),
    };
  }

  async function discoverProvider(issuerUrl: string, forceRefresh = false): Promise<OidcDiscoveryDoc> {
    const clean = issuerUrl.trim().replace(/\/+$/, "");
    if (!clean) throw new Error("OIDC issuer URL is not configured");
    if (
      !forceRefresh &&
      discoveryCache &&
      discoveryCache.issuer === clean &&
      Date.now() - discoveryCache.fetchedAt < DISCOVERY_TTL_MS
    ) {
      return discoveryCache.doc;
    }
    const wellKnownUrl = clean.endsWith("/.well-known/openid-configuration")
      ? clean
      : `${clean}/.well-known/openid-configuration`;
    const res = await fetch(wellKnownUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new Error(`OIDC discovery failed (${res.status} ${res.statusText})`);
    }
    const doc = (await res.json()) as Partial<OidcDiscoveryDoc>;
    if (!doc.authorization_endpoint || !doc.token_endpoint) {
      throw new Error("OIDC discovery document missing authorization_endpoint or token_endpoint");
    }
    const resolved: OidcDiscoveryDoc = {
      issuer: doc.issuer || clean,
      authorization_endpoint: doc.authorization_endpoint,
      token_endpoint: doc.token_endpoint,
      ...(doc.userinfo_endpoint ? { userinfo_endpoint: doc.userinfo_endpoint } : {}),
    };
    discoveryCache = { issuer: clean, doc: resolved, fetchedAt: Date.now() };
    return resolved;
  }

  function pruneExpiredFlows(): void {
    const now = Date.now();
    for (const [key, flow] of pendingFlows.entries()) {
      if (now - flow.createdAt > FLOW_TTL_MS) {
        pendingFlows.delete(key);
      }
    }
  }

  // ---- Public: check whether OIDC SSO is enabled ----
  app.get("/api/auth/oidc/config", async () => {
    const cfg = getEffectiveConfig();
    const ready = cfg.enabled && Boolean(cfg.issuerUrl) && Boolean(cfg.clientId);
    return {
      enabled: ready,
      displayName: cfg.displayName,
    };
  });

  // ---- Public: initiate OIDC Authorization Code + PKCE flow ----
  app.get("/api/auth/oidc/start", async (req, reply) => {
    const cfg = getEffectiveConfig();
    if (!cfg.enabled || !cfg.issuerUrl || !cfg.clientId) {
      return reply.redirect("/?oidc_error=oidc_not_configured");
    }
    try {
      const doc = await discoverProvider(cfg.issuerUrl);
      pruneExpiredFlows();

      const state = crypto.randomBytes(32).toString("hex");
      const nonce = crypto.randomBytes(32).toString("hex");
      const codeVerifier = base64Url(crypto.randomBytes(32));
      const codeChallenge = sha256Base64Url(codeVerifier);
      const redirectUri = cfg.redirectUri || `${requestOrigin(req)}/api/auth/oidc/callback`;

      pendingFlows.set(state, {
        codeVerifier,
        nonce,
        redirectUri,
        createdAt: Date.now(),
      });

      const authUrl = new URL(doc.authorization_endpoint);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("client_id", cfg.clientId);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("scope", cfg.scopes);
      authUrl.searchParams.set("state", state);
      authUrl.searchParams.set("nonce", nonce);
      authUrl.searchParams.set("code_challenge", codeChallenge);
      authUrl.searchParams.set("code_challenge_method", "S256");

      return reply.redirect(authUrl.toString());
    } catch (err) {
      req.log.error({ err }, "OIDC start failed");
      return reply.redirect("/?oidc_error=oidc_discovery_failed");
    }
  });

  // ---- Public: OIDC callback ----
  app.get("/api/auth/oidc/callback", async (req, reply) => {
    const query = (req.query ?? {}) as {
      code?: string;
      state?: string;
      error?: string;
      error_description?: string;
    };

    if (query.error) {
      return reply.redirect(`/?oidc_error=${encodeURIComponent(query.error)}`);
    }
    if (!query.code || !query.state) {
      return reply.redirect("/?oidc_error=missing_code_or_state");
    }

    const flow = pendingFlows.get(query.state);
    pendingFlows.delete(query.state); // single-use
    if (!flow || Date.now() - flow.createdAt > FLOW_TTL_MS) {
      return reply.redirect("/?oidc_error=invalid_or_expired_state");
    }

    const cfg = getEffectiveConfig();
    if (!cfg.enabled || !cfg.issuerUrl || !cfg.clientId) {
      return reply.redirect("/?oidc_error=oidc_not_configured");
    }

    try {
      const doc = await discoverProvider(cfg.issuerUrl);
      const tokenParams = new URLSearchParams({
        grant_type: "authorization_code",
        code: query.code,
        redirect_uri: flow.redirectUri,
        client_id: cfg.clientId,
        code_verifier: flow.codeVerifier,
      });
      if (cfg.clientSecret) {
        tokenParams.set("client_secret", cfg.clientSecret);
      }

      const tokenRes = await fetch(doc.token_endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: tokenParams.toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!tokenRes.ok) {
        req.log.warn({ status: tokenRes.status }, "OIDC token exchange failed");
        return reply.redirect("/?oidc_error=token_exchange_failed");
      }

      const tokens = (await tokenRes.json()) as {
        access_token?: string;
        id_token?: string;
      };

      const idClaims = tokens.id_token ? decodeJwtPayload(tokens.id_token) : null;
      if (idClaims && typeof idClaims.nonce === "string" && idClaims.nonce !== flow.nonce) {
        return reply.redirect("/?oidc_error=invalid_nonce");
      }

      let userInfo: Record<string, unknown> = {};
      if (doc.userinfo_endpoint && tokens.access_token) {
        try {
          const uiRes = await fetch(doc.userinfo_endpoint, {
            headers: {
              Authorization: `Bearer ${tokens.access_token}`,
              Accept: "application/json",
            },
            signal: AbortSignal.timeout(10_000),
          });
          if (uiRes.ok) {
            userInfo = (await uiRes.json()) as Record<string, unknown>;
          }
        } catch {
          /* fall back to id_token claims */
        }
      }

      const rawEmail =
        (typeof userInfo.email === "string" && userInfo.email) ||
        (typeof idClaims?.email === "string" && idClaims.email) ||
        "";
      const email = rawEmail.trim().toLowerCase();
      if (!email || !email.includes("@")) {
        return reply.redirect("/?oidc_error=email_claim_missing");
      }

      const displayName =
        (typeof userInfo.name === "string" && userInfo.name.trim()) ||
        (typeof userInfo.preferred_username === "string" && userInfo.preferred_username.trim()) ||
        (typeof idClaims?.name === "string" && idClaims.name.trim()) ||
        (typeof idClaims?.preferred_username === "string" && idClaims.preferred_username.trim()) ||
        email.split("@")[0] ||
        "User";

      let userRow = app.db
        .prepare("SELECT * FROM users WHERE email = ?")
        .get(email) as UserRow | undefined;

      if (userRow && userRow.disabled) {
        return reply.redirect("/?oidc_error=account_disabled");
      }

      if (!userRow) {
        if (!cfg.autoProvision) {
          return reply.redirect("/?oidc_error=account_not_found");
        }
        const totalUsers = (
          app.db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number }
        ).c;
        const id = ulid();
        const role = totalUsers === 0 ? "admin" : "author";
        const passHash = await hashPassword(crypto.randomBytes(32).toString("hex"));
        const now = new Date().toISOString();
        app.db
          .prepare(
            "INSERT INTO users (id, email, pass_hash, display_name, role, disabled, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)",
          )
          .run(id, email, passHash, displayName.slice(0, 80), role, now);
        userRow = app.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow;
      }

      const token = createSession(app.db, userRow.id);
      setSessionCookie(reply, token, req);

      try {
        app.db
          .prepare(
            "INSERT INTO audit_log (id, actor_id, action, target_type, target_id, detail_json, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          )
          .run(
            ulid(),
            userRow.id,
            "auth.oidc_login",
            "user",
            userRow.id,
            JSON.stringify({ email: userRow.email, provider: cfg.displayName }),
            new Date().toISOString(),
          );
      } catch {
        /* ignore audit error */
      }

      return reply.redirect("/");
    } catch (err) {
      req.log.error({ err }, "OIDC callback failed");
      return reply.redirect("/?oidc_error=oidc_callback_failed");
    }
  });

  // ---- Admin: read OIDC config ----
  app.get("/api/admin/oidc", async (req) => {
    requireAdmin(req);
    const cfg = getEffectiveConfig();
    return {
      enabled: cfg.enabled,
      displayName: cfg.displayName,
      issuerUrl: cfg.issuerUrl,
      clientId: cfg.clientId,
      hasClientSecret: Boolean(cfg.clientSecret),
      scopes: cfg.scopes,
      autoProvision: cfg.autoProvision,
      redirectUri: cfg.redirectUri,
      defaultCallbackUrl: `${requestOrigin(req)}/api/auth/oidc/callback`,
      envManaged: hasEnvOverrides(),
    };
  });

  // ---- Admin: update OIDC config ----
  app.put("/api/admin/oidc", async (req, reply) => {
    requireAdmin(req);
    const parsed = oidcUpdateSchema.parse(req.body ?? {});
    const current = loadPersistedOidc();
    const next: OidcConfig = {
      enabled: parsed.enabled ?? Boolean(current.enabled),
      displayName: parsed.displayName ?? current.displayName ?? "PocketID",
      issuerUrl: (parsed.issuerUrl ?? current.issuerUrl ?? "").trim().replace(/\/+$/, ""),
      clientId: (parsed.clientId ?? current.clientId ?? "").trim(),
      clientSecret: parsed.clearClientSecret
        ? ""
        : parsed.clientSecret !== undefined && parsed.clientSecret.length > 0
          ? parsed.clientSecret.trim()
          : (current.clientSecret ?? ""),
      scopes: parsed.scopes ?? current.scopes ?? "openid profile email",
      autoProvision:
        parsed.autoProvision ??
        (typeof current.autoProvision === "boolean" ? current.autoProvision : true),
      redirectUri: (parsed.redirectUri ?? current.redirectUri ?? "").trim(),
    };
    try {
      mkdirSync(sysConfigDir, { recursive: true });
      writeFileSync(oidcConfigPath, JSON.stringify(next, null, 2), "utf8");
      discoveryCache = null;
      return {
        ok: true,
        enabled: next.enabled,
        displayName: next.displayName,
        issuerUrl: next.issuerUrl,
        clientId: next.clientId,
        hasClientSecret: Boolean(next.clientSecret),
        scopes: next.scopes,
        autoProvision: next.autoProvision,
        redirectUri: next.redirectUri,
        envManaged: hasEnvOverrides(),
      };
    } catch (err) {
      return reply.code(500).send({
        error: "save_oidc_failed",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // ---- Admin: test OIDC discovery ----
  app.post("/api/admin/oidc/test", async (req, reply) => {
    requireAdmin(req);
    const body = (req.body ?? {}) as { issuerUrl?: string };
    const issuer = body.issuerUrl?.trim() || getEffectiveConfig().issuerUrl;
    if (!issuer) {
      return reply.code(400).send({ ok: false, error: "issuer_required" });
    }
    try {
      const doc = await discoverProvider(issuer, true);
      return {
        ok: true,
        issuer: doc.issuer,
        authorizationEndpoint: doc.authorization_endpoint,
        tokenEndpoint: doc.token_endpoint,
        userinfoEndpoint: doc.userinfo_endpoint ?? null,
      };
    } catch (err) {
      return reply.code(400).send({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
