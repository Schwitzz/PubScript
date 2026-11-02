import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import argon2 from "argon2";
import { ulid } from "ulid";
import { z } from "zod";
import type { User } from "@pubscript/core";
import type { Db } from "./db.js";
import { toUser, type UserRow } from "./mapping.js";

const SESSION_COOKIE = "ps_session";
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000; // 30 days

// ---- password hashing (OWASP Argon2id parameters) ----
const ARGON2_OPTS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 4,
};

export const hashPassword = (pw: string): Promise<string> =>
  argon2.hash(pw, ARGON2_OPTS);

export const verifyPassword = (hash: string, pw: string): Promise<boolean> =>
  argon2.verify(hash, pw);

// Precomputed dummy hash to prevent timing-based user enumeration on login
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword("pubscript-dummy-anti-enumeration-secret");
  }
  return dummyHashPromise;
}

// ---- session tokens (256-bit CSPRNG; store only the SHA-256 hash in SQLite) ----
export function newToken(): string {
  return crypto.randomBytes(32).toString("hex");
}
function tokenHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createSession(db: Db, userId: string): string {
  const token = newToken();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  // Prune expired sessions opportunistically
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(nowIso);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
  ).run(
    tokenHash(token),
    userId,
    new Date(now + SESSION_TTL_MS).toISOString(),
    nowIso,
  );
  return token;
}

export function destroySession(db: Db, token: string): void {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
}

/** Resolve a presented token to a live, non-disabled user (or null). */
export function userFromToken(db: Db, token: string | null | undefined): UserRow | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.pass_hash, u.display_name, u.role, u.disabled, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0`,
    )
    .get(tokenHash(token), new Date().toISOString()) as UserRow | undefined;
  return row ?? null;
}

// ---- fixed-window rate limiter ----
export function makeRateLimiter(windowMs: number, max: number): (key: string) => boolean {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (key: string): boolean => {
    const now = Date.now();
    const e = hits.get(key);
    if (!e || now > e.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    e.count += 1;
    return e.count <= max;
  };
}

// ---- request hook: populate req.user from bearer header or cookie ----
export function bearerToken(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (h?.startsWith("Bearer ")) return h.slice(7);
  return null;
}

export function registerAuthHook(app: FastifyInstance): void {
  // Purge legacy auto-bootstrapped placeholder user if it is the only user in DB
  try {
    const users = app.db
      .prepare("SELECT id, email FROM users")
      .all() as Array<{ id: string; email: string }>;
    if (users.length === 1 && users[0]?.email === "admin@pubscript.local" && !process.env.VITEST) {
      const legacyId = users[0].id;
      app.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(legacyId);
      app.db.prepare("DELETE FROM users WHERE id = ?").run(legacyId);
    }
  } catch {
    /* ignore */
  }

  app.addHook("onRequest", async (req) => {
    const db = app.db;
    const token =
      bearerToken(req) ?? (req.cookies[SESSION_COOKIE] as string | undefined) ?? null;
    const row = userFromToken(db, token);
    req.user = row ? toUser(row) : null;
  });
}

function isSecureRequest(req: FastifyRequest): boolean {
  if (req.protocol === "https") return true;
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string" && proto.split(",")[0]?.trim().toLowerCase() === "https") {
    return true;
  }
  return false;
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  req?: FastifyRequest,
): void {
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: req ? isSecureRequest(req) : false,
    maxAge: SESSION_TTL_MS / 1000,
  });
}
export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

// ---- guards ----
export function requireAuth(req: FastifyRequest): void {
  if (!req.user) throw req.server.httpErrors.create(401, { error: "unauthorized" });
}
export function requireAdmin(req: FastifyRequest): void {
  requireAuth(req);
  if (req.user!.role !== "admin") {
    throw req.server.httpErrors.create(403, { error: "forbidden" });
  }
}
export function canAccessProject(
  db: Db,
  user: User,
  projectId: string,
  needWrite = false,
): boolean {
  const proj = db.prepare("SELECT owner_id FROM projects WHERE id = ?").get(projectId) as
    | { owner_id: string }
    | undefined;
  if (!proj) return false;
  if (user.role === "admin" || proj.owner_id === user.id) return true;
  const share = db
    .prepare("SELECT perm FROM project_shares WHERE project_id = ? AND user_id = ?")
    .get(projectId, user.id) as { perm: "read" | "edit" } | undefined;
  if (!share) return false;
  return needWrite ? share.perm === "edit" : true;
}

// ---- auth routes ----
const setupSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(256),
  displayName: z.string().trim().min(1).max(80),
});
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(256),
});
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(256),
});

export function registerAuthRoutes(app: FastifyInstance): void {
  const authLimiter = makeRateLimiter(60_000, 10); // 10 auth attempts / min / IP

  // Check whether the instance has been initialized with an admin user and whether the caller is authenticated
  app.get("/api/auth/status", async (req) => {
    const count = (
      app.db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }
    ).n;
    const ua = String(req.headers["user-agent"] ?? "");
    const chMobile = String(req.headers["sec-ch-ua-mobile"] ?? "");
    const isMobileClient =
      chMobile === "?1" ||
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
    return {
      initialized: count > 0,
      authenticated: Boolean(req.user),
      user: req.user ?? null,
      isMobileClient,
    };
  });

  // First-install administrator setup (only permitted when 0 users exist in DB)
  app.post("/api/auth/setup", async (req, reply) => {
    if (!authLimiter(req.ip)) {
      throw app.httpErrors.create(429, { error: "rate_limited" });
    }
    const db = app.db;
    const userCount = (
      db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }
    ).n;
    if (userCount > 0) {
      throw app.httpErrors.create(403, {
        error: "already_initialized",
        message: "Administrator account has already been created. Please sign in.",
      });
    }

    const body = setupSchema.parse(req.body);
    const id = ulid();
    const now = new Date().toISOString();
    const passHash = await hashPassword(body.password);

    db.prepare(
      "INSERT INTO users (id, email, pass_hash, display_name, role, disabled, created_at) VALUES (?, ?, ?, ?, 'admin', 0, ?)",
    ).run(id, body.email, passHash, body.displayName, now);
    db.prepare(
      "INSERT INTO audit (id, at, user_id, action, detail) VALUES (?, ?, ?, 'auth.setup', ?)",
    ).run(ulid(), now, id, JSON.stringify({ email: body.email, ip: req.ip }));

    const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow;
    const token = createSession(db, id);
    setSessionCookie(reply, token, req);
    return { token, user: toUser(row) };
  });

  // Register: creates first admin if DB has 0 users; otherwise requires an authenticated Admin
  app.post("/api/auth/register", async (req, reply) => {
    if (!authLimiter(req.ip)) {
      throw app.httpErrors.create(429, { error: "rate_limited" });
    }
    const db = app.db;
    const isFirst =
      (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n === 0;
    if (!isFirst) {
      requireAdmin(req);
    }

    const body = setupSchema.parse(req.body);
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(body.email);
    if (existing) throw app.httpErrors.create(409, { error: "email_taken" });

    const role = isFirst ? "admin" : "author";
    const id = ulid();
    const now = new Date().toISOString();
    const passHash = await hashPassword(body.password);
    db.prepare(
      "INSERT INTO users (id, email, pass_hash, display_name, role, disabled, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)",
    ).run(id, body.email, passHash, body.displayName, role, now);
    db.prepare(
      "INSERT INTO audit (id, at, user_id, action, detail) VALUES (?, ?, ?, 'auth.register', ?)",
    ).run(ulid(), now, id, JSON.stringify({ email: body.email, first: isFirst }));

    const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow;
    const token = createSession(db, id);
    setSessionCookie(reply, token, req);
    return { token, user: toUser(row) };
  });

  app.post("/api/auth/login", async (req, reply) => {
    const body = loginSchema.parse(req.body);
    const rateKey = `${req.ip}:${body.email}`;
    if (!authLimiter(rateKey)) {
      throw app.httpErrors.create(429, { error: "rate_limited" });
    }
    const db = app.db;
    const row = db
      .prepare("SELECT * FROM users WHERE LOWER(email) = ?")
      .get(body.email) as UserRow | undefined;

    if (!row) {
      await verifyPassword(await getDummyHash(), body.password);
      throw app.httpErrors.create(401, { error: "bad_credentials" });
    }

    const valid = await verifyPassword(row.pass_hash, body.password);
    if (!valid || row.disabled) {
      db.prepare(
        "INSERT INTO audit (id, at, user_id, action, detail) VALUES (?, ?, ?, 'auth.login_failed', ?)",
      ).run(
        ulid(),
        new Date().toISOString(),
        row.id,
        JSON.stringify({ email: body.email, ip: req.ip }),
      );
      throw app.httpErrors.create(401, { error: "bad_credentials" });
    }

    db.prepare(
      "INSERT INTO audit (id, at, user_id, action, detail) VALUES (?, ?, ?, 'auth.login', ?)",
    ).run(
      ulid(),
      new Date().toISOString(),
      row.id,
      JSON.stringify({ email: body.email, ip: req.ip }),
    );

    const token = createSession(db, row.id);
    setSessionCookie(reply, token, req);
    return { token, user: toUser(row) };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const token =
      bearerToken(req) ?? (req.cookies[SESSION_COOKIE] as string | undefined) ?? null;
    if (token) destroySession(app.db, token);
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.post("/api/auth/change-password", async (req, reply) => {
    requireAuth(req);
    const body = changePasswordSchema.parse(req.body);
    const db = app.db;
    const row = db
      .prepare("SELECT * FROM users WHERE id = ?")
      .get(req.user!.id) as UserRow | undefined;
    if (!row || !(await verifyPassword(row.pass_hash, body.currentPassword))) {
      throw app.httpErrors.create(401, { error: "bad_credentials" });
    }
    const nextHash = await hashPassword(body.newPassword);
    db.prepare("UPDATE users SET pass_hash = ? WHERE id = ?").run(nextHash, row.id);
    // Revoke all existing sessions for this user and issue a fresh one
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(row.id);
    const token = createSession(db, row.id);
    setSessionCookie(reply, token, req);
    db.prepare(
      "INSERT INTO audit (id, at, user_id, action, detail) VALUES (?, ?, ?, 'auth.password_change', ?)",
    ).run(ulid(), new Date().toISOString(), row.id, JSON.stringify({ ip: req.ip }));
    return { ok: true, token };
  });

  app.get("/api/auth/me", async (req) => {
    requireAuth(req);
    return { user: req.user };
  });

  // Test-only bootstrap helper (disabled in production once initialized)
  app.post("/api/auth/bootstrap-admin", async (req, reply) => {
    if (!process.env.VITEST && process.env.NODE_ENV !== "test") {
      throw app.httpErrors.create(403, {
        error: "bootstrap_disabled",
        message: "Automatic bootstrap is disabled. Use /api/auth/setup or /api/auth/login.",
      });
    }
    const db = app.db;
    let adminRow = db
      .prepare(
        "SELECT * FROM users WHERE role = 'admin' AND disabled = 0 ORDER BY created_at ASC LIMIT 1",
      )
      .get() as UserRow | undefined;

    if (!adminRow) {
      const id = ulid();
      const now = new Date().toISOString();
      const email = process.env.PUBSCRIPT_ADMIN_EMAIL ?? "admin@pubscript.local";
      const password = process.env.PUBSCRIPT_ADMIN_PASSWORD ?? "admin12345";
      const passHash = await hashPassword(password);
      db.prepare(
        "INSERT INTO users (id, email, pass_hash, display_name, role, disabled, created_at) VALUES (?, ?, ?, ?, 'admin', 0, ?)",
      ).run(id, email, passHash, "Local Admin", now);
      adminRow = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow;
    }

    const token = createSession(db, adminRow.id);
    setSessionCookie(reply, token, req);
    return { token, user: toUser(adminRow) };
  });
}
