import { createUlid, type AuditLogEntry, type Role, type User } from "@pubscript/core";
import { useSettings } from "./store/settings.js";

const BASE = "/api";
const TOKEN_KEY = "pubscript.auth.token.v1";
const LOCAL_AUTH_KEY = "pubscript.local.auth.v2";
const LOCAL_SESSION_KEY = "pubscript.local.session.v2";
const LOCAL_USERS_KEY = "pubscript.local.admin.users.v2";
const LOCAL_AUDIT_KEY = "pubscript.local.admin.audit.v1";

export interface AdminStats {
  users: number;
  projects: number;
  chapters: number;
  worldItems: number;
  auditEntries: number;
  disabledUsers: number;
}

export interface AuthStatusResponse {
  initialized: boolean;
  authenticated: boolean;
  user: User | null;
}

interface LocalAuthRecord {
  user: User;
  saltHex: string;
  hashHex: string;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : "0" + hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function derivePbkdf2Hex(password: string, saltHex: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      enc.encode(password),
      { name: "PBKDF2" },
      false,
      ["deriveBits"],
    );
    const saltBytes = hexToBytes(saltHex);
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: saltBytes.buffer as ArrayBuffer,
        iterations: 150_000,
        hash: "SHA-256",
      },
      keyMaterial,
      256,
    );
    return bytesToHex(new Uint8Array(bits));
  }
  // Fallback only if SubtleCrypto is unavailable in test env
  return btoa(`${saltHex}:${password}`);
}

function loadLocalAuthRecords(): LocalAuthRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_AUTH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalAuthRecord[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    /* ignore */
  }
  return [];
}

function saveLocalAuthRecords(records: LocalAuthRecord[]): void {
  try {
    localStorage.setItem(LOCAL_AUTH_KEY, JSON.stringify(records));
    localStorage.setItem(
      LOCAL_USERS_KEY,
      JSON.stringify(records.map((r) => r.user)),
    );
  } catch {
    /* ignore */
  }
}

function getLocalSessionUser(): User | null {
  try {
    const userId = sessionStorage.getItem(LOCAL_SESSION_KEY) ?? localStorage.getItem(LOCAL_SESSION_KEY);
    if (!userId) return null;
    const rec = loadLocalAuthRecords().find((r) => r.user.id === userId && !r.user.disabled);
    return rec?.user ?? null;
  } catch {
    return null;
  }
}

function setLocalSessionUser(user: User | null): void {
  try {
    if (user) {
      sessionStorage.setItem(LOCAL_SESSION_KEY, user.id);
      localStorage.setItem(LOCAL_SESSION_KEY, user.id);
    } else {
      sessionStorage.removeItem(LOCAL_SESSION_KEY);
      localStorage.removeItem(LOCAL_SESSION_KEY);
    }
  } catch {
    /* ignore */
  }
}

function loadLocalUsers(): User[] {
  const fromAuth = loadLocalAuthRecords().map((r) => r.user);
  if (fromAuth.length > 0) return fromAuth;
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as User[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    /* ignore */
  }
  return [];
}

function saveLocalUsers(users: User[]): void {
  try {
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  } catch {
    /* ignore */
  }
}

function loadLocalAudit(): AuditLogEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_AUDIT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AuditLogEntry[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    /* ignore */
  }
  return [];
}

function appendLocalAudit(action: string, detail: Record<string, unknown>, userId = "admin"): void {
  const entries = loadLocalAudit();
  entries.unshift({
    id: createUlid(),
    at: new Date().toISOString(),
    userId,
    action,
    detail,
  });
  try {
    localStorage.setItem(LOCAL_AUDIT_KEY, JSON.stringify(entries.slice(0, 500)));
  } catch {
    /* ignore */
  }
}

function buildHostEndpoints(path: string, portHint?: number): string[] {
  const list = [path];
  if (portHint && typeof window !== "undefined" && window.location) {
    const host = (window.location.hostname || "").toLowerCase();
    const isLoopback =
      host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
    if (
      isLoopback &&
      window.location.protocol === "http:" &&
      String(portHint) !== window.location.port
    ) {
      list.push(`http://${host}:${portHint}${path}`);
    }
  }
  return list;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getStoredToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra ?? {}),
  };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const { serverEnabled } = useSettings.getState();
  if (!serverEnabled) {
    throw new Error("Server disabled in settings (Local Storage Mode)");
  }
  const headers: Record<string, string> = {
    ...(init?.body ? { "Content-Type": "application/json" } : {}),
    ...authHeaders(init?.headers as Record<string, string> | undefined),
  };

  const res = await fetch(`${BASE}${path}`, {
    credentials: "include",
    ...init,
    headers,
  });

  const contentType = res.headers.get("content-type") ?? "";

  if (!res.ok) {
    let detail = res.statusText;
    if (contentType.includes("application/json")) {
      try {
        const body = (await res.json()) as { error?: string; message?: string };
        if (body.message) detail = body.message;
        else if (body.error) detail = body.error;
      } catch {
        /* ignore */
      }
    }
    throw new Error(`${res.status} ${res.statusText}: ${detail}`);
  }

  if (res.status === 204) return undefined as T;

  if (!contentType.includes("application/json")) {
    throw new Error("API returned non-JSON response (offline fallback)");
  }

  return (await res.json()) as T;
}

export const api = {
  // ---- Auth & First-Install Setup ----
  authStatus: async (): Promise<AuthStatusResponse> => {
    try {
      const res = await fetch(`${BASE}/auth/status`, {
        credentials: "include",
        headers: authHeaders(),
      });
      const ct = res.headers.get("content-type") ?? "";
      if (res.ok && ct.includes("application/json")) {
        const data = (await res.json()) as AuthStatusResponse;
        return data;
      }
    } catch {
      /* offline fallback */
    }
    const records = loadLocalAuthRecords();
    const currentUser = getLocalSessionUser();
    return {
      initialized: records.length > 0,
      authenticated: Boolean(currentUser),
      user: currentUser,
    };
  },

  setupAdmin: async (input: {
    email: string;
    displayName: string;
    password: string;
  }): Promise<{ token: string; user: User }> => {
    const cleanEmail = input.email.trim().toLowerCase();
    const cleanName = input.displayName.trim();
    const salt = new Uint8Array(16);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(salt);
    }
    const saltHex = bytesToHex(salt);
    const hashHex = await derivePbkdf2Hex(input.password, saltHex);

    try {
      const res = await fetch(`${BASE}/auth/setup`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          displayName: cleanName,
          password: input.password,
        }),
      });
      const ct = res.headers.get("content-type") ?? "";
      if (ct.includes("application/json")) {
        const data = (await res.json()) as {
          token?: string;
          user?: User;
          error?: string;
          message?: string;
        };
        if (!res.ok) {
          throw new Error(data.message ?? data.error ?? "Failed to set up administrator account");
        }
        if (data.token && data.user) {
          setStoredToken(data.token);
          saveLocalAuthRecords([{ user: data.user, saltHex, hashHex }]);
          setLocalSessionUser(data.user);
          return { token: data.token, user: data.user };
        }
      }
    } catch (e) {
      if (e instanceof Error && (e.message.includes("already_initialized") || e.message.includes("already been"))) {
        throw e;
      }
    }

    // Offline local setup fallback
    const existing = loadLocalAuthRecords();
    if (existing.length > 0) {
      throw new Error("Administrator account has already been created. Please sign in.");
    }
    const localUser: User = {
      id: createUlid(),
      email: cleanEmail,
      displayName: cleanName,
      role: "admin",
      disabled: false,
      createdAt: new Date().toISOString(),
    };
    const token = createUlid();
    setStoredToken(token);
    saveLocalAuthRecords([{ user: localUser, saltHex, hashHex }]);
    setLocalSessionUser(localUser);
    appendLocalAudit("auth.setup", { email: cleanEmail }, localUser.id);
    return { token, user: localUser };
  },

  login: async (email: string, password: string): Promise<{ token: string; user: User }> => {
    const cleanEmail = email.trim().toLowerCase();
    try {
      const res = await fetch(`${BASE}/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const ct = res.headers.get("content-type") ?? "";
      if (ct.includes("application/json")) {
        const data = (await res.json()) as {
          token?: string;
          user?: User;
          error?: string;
        };
        if (res.status === 429) {
          throw new Error("Too many sign-in attempts. Please wait a minute and try again.");
        }
        if (!res.ok || !data.token || !data.user) {
          throw new Error("Invalid email or password.");
        }
        setStoredToken(data.token);
        setLocalSessionUser(data.user);
        return { token: data.token, user: data.user };
      }
    } catch (e) {
      if (
        e instanceof Error &&
        (e.message.includes("Invalid email") || e.message.includes("Too many sign-in"))
      ) {
        throw e;
      }
    }

    // Offline local verification fallback
    const records = loadLocalAuthRecords();
    const record = records.find((r) => r.user.email.toLowerCase() === cleanEmail);
    if (!record || record.user.disabled) {
      throw new Error("Invalid email or password.");
    }
    const candidateHash = await derivePbkdf2Hex(password, record.saltHex);
    if (candidateHash !== record.hashHex) {
      appendLocalAudit("auth.login_failed", { email: cleanEmail }, record.user.id);
      throw new Error("Invalid email or password.");
    }
    const token = createUlid();
    setStoredToken(token);
    setLocalSessionUser(record.user);
    appendLocalAudit("auth.login", { email: cleanEmail }, record.user.id);
    return { token, user: record.user };
  },

  logout: async (): Promise<{ ok: true }> => {
    try {
      await fetch(`${BASE}/auth/logout`, {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
      });
    } catch {
      /* ignore */
    }
    setStoredToken(null);
    setLocalSessionUser(null);
    return { ok: true };
  },

  changePassword: async (
    currentPassword: string,
    newPassword: string,
  ): Promise<{ ok: true }> => {
    const out = await request<{ ok: true; token?: string }>("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (out.token) setStoredToken(out.token);
    return { ok: true };
  },

  me: () => request<{ user: User | null }>("/auth/me"),

  register: (email: string, password: string, displayName: string) =>
    request<{ token: string; user: User }>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, displayName }),
    }),

  // ---- Admin ----
  adminStats: async (): Promise<AdminStats> => {
    try {
      return await request<AdminStats>("/admin/stats");
    } catch {
      const users = loadLocalUsers();
      const audit = loadLocalAudit();
      return {
        users: users.length,
        projects: 1,
        chapters: 3,
        worldItems: 2,
        auditEntries: audit.length,
        disabledUsers: users.filter((u) => u.disabled).length,
      };
    }
  },

  listUsers: async (): Promise<User[]> => {
    try {
      const users = await request<User[]>("/admin/users");
      saveLocalUsers(users);
      return users;
    } catch {
      return loadLocalUsers();
    }
  },

  createUser: async (input: {
    email: string;
    displayName: string;
    role: Role;
    password?: string;
  }): Promise<User> => {
    try {
      return await request<User>("/admin/users", {
        method: "POST",
        body: JSON.stringify(input),
      });
    } catch (e) {
      if (e instanceof Error && e.message.includes("email_taken")) {
        throw new Error("A user with that email already exists.");
      }
      const users = loadLocalUsers();
      if (users.some((u) => u.email.toLowerCase() === input.email.toLowerCase())) {
        throw new Error("A user with that email already exists.");
      }
      const created: User = {
        id: createUlid(),
        email: input.email.trim().toLowerCase(),
        displayName: input.displayName.trim(),
        role: input.role,
        disabled: false,
        createdAt: new Date().toISOString(),
      };
      users.unshift(created);
      saveLocalUsers(users);
      appendLocalAudit("user_create", {
        targetId: created.id,
        email: created.email,
        role: created.role,
      });
      return created;
    }
  },

  updateUser: async (
    id: string,
    patch: { email?: string; displayName?: string; role?: Role; disabled?: boolean; password?: string },
  ): Promise<User> => {
    try {
      return await request<User>(`/admin/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
    } catch {
      const users = loadLocalUsers();
      const idx = users.findIndex((u) => u.id === id);
      if (idx === -1) throw new Error("User not found");
      const updated: User = {
        ...users[idx]!,
        ...(patch.email !== undefined ? { email: patch.email.trim().toLowerCase() } : {}),
        ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
        ...(patch.role !== undefined ? { role: patch.role } : {}),
        ...(patch.disabled !== undefined ? { disabled: patch.disabled } : {}),
      };
      users[idx] = updated;
      saveLocalUsers(users);
      appendLocalAudit("user_update", { targetId: id, changes: Object.keys(patch) });
      return updated;
    }
  },

  setUsersDisabled: async (id: string, disabled: boolean): Promise<User> => {
    return api.updateUser(id, { disabled });
  },

  deleteUser: async (id: string): Promise<{ ok: true }> => {
    try {
      return await request<{ ok: true }>(`/admin/users/${id}`, {
        method: "DELETE",
      });
    } catch {
      const users = loadLocalUsers();
      const target = users.find((u) => u.id === id);
      saveLocalUsers(users.filter((u) => u.id !== id));
      appendLocalAudit("user_delete", { targetId: id, email: target?.email ?? "" });
      return { ok: true };
    }
  },

  listAudit: async (params?: {
    userId?: string;
    action?: string;
    limit?: number;
  }): Promise<{
    items: AuditLogEntry[];
    total: number;
    limit: number;
    offset: number;
  }> => {
    try {
      const q = new URLSearchParams();
      if (params?.userId) q.set("userId", params.userId);
      if (params?.action) q.set("action", params.action);
      if (params?.limit) q.set("limit", String(params.limit));
      const suffix = q.toString() ? `?${q.toString()}` : "";
      const res = await request<{
        items: AuditLogEntry[];
        total: number;
        limit: number;
        offset: number;
      }>(`/admin/audit${suffix}`);
      try {
        localStorage.setItem(LOCAL_AUDIT_KEY, JSON.stringify(res.items));
      } catch {
        /* ignore */
      }
      return res;
    } catch {
      const items = loadLocalAudit();
      return {
        items,
        total: items.length,
        limit: params?.limit ?? 200,
        offset: 0,
      };
    }
  },

  clearAudit: async (keepAll = false): Promise<{ ok: true; deleted: number }> => {
    try {
      return await request<{ ok: true; deleted: number }>("/admin/audit/clear", {
        method: "POST",
        body: JSON.stringify({ keepAll }),
      });
    } catch {
      const prev = loadLocalAudit().length;
      try {
        localStorage.setItem(LOCAL_AUDIT_KEY, JSON.stringify([]));
      } catch {
        /* ignore */
      }
      return { ok: true, deleted: prev };
    }
  },

  getServerConfig: async (portHint?: number): Promise<{
    online: boolean;
    ok?: boolean;
    status?: number;
    error?: string;
    enabled: boolean;
    host?: string;
    activeHost?: string;
    allowedHosts?: string;
    port: number;
    activePort?: number;
    webPort?: number;
    activeWebPort?: number;
    startOnBoot: boolean;
    projectDirectory?: string;
    runtimeMode?: "desktop" | "docker" | "web";
  }> => {
    const endpoints = buildHostEndpoints("/api/system/server-config", portHint);
    let lastHttpError: { status: number; error: string } | null = null;
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          credentials: "include",
          headers: authHeaders(),
        });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && ct.includes("application/json")) {
          const data = (await res.json()) as {
            enabled: boolean;
            host?: string;
            activeHost?: string;
            allowedHosts?: string;
            port: number;
            activePort?: number;
            webPort?: number;
            activeWebPort?: number;
            startOnBoot: boolean;
            projectDirectory?: string;
            runtimeMode?: "desktop" | "docker" | "web";
          };
          return {
            online: true,
            ok: true,
            status: res.status,
            enabled: data.enabled,
            ...(data.host ? { host: data.host } : {}),
            ...(data.activeHost ? { activeHost: data.activeHost } : {}),
            ...(data.allowedHosts ? { allowedHosts: data.allowedHosts } : {}),
            port: data.port,
            ...(data.activePort !== undefined ? { activePort: data.activePort } : {}),
            ...(data.webPort !== undefined ? { webPort: data.webPort } : {}),
            ...(data.activeWebPort !== undefined ? { activeWebPort: data.activeWebPort } : {}),
            startOnBoot: data.startOnBoot,
            ...(data.projectDirectory ? { projectDirectory: data.projectDirectory } : {}),
            ...(data.runtimeMode ? { runtimeMode: data.runtimeMode } : {}),
          };
        }
        if (ct.includes("application/json")) {
          let errCode = `http_${res.status}`;
          try {
            const body = (await res.json()) as { error?: string; message?: string };
            errCode = body.error || body.message || errCode;
          } catch {
            /* ignore */
          }
          lastHttpError = { status: res.status, error: errCode };
          if (res.status === 401 || res.status === 403) {
            break;
          }
        }
      } catch {
        /* try next endpoint */
      }
    }
    return {
      online: lastHttpError !== null,
      ok: false,
      ...(lastHttpError ? { status: lastHttpError.status, error: lastHttpError.error } : {}),
      enabled: true,
      host: "127.0.0.1",
      allowedHosts: "localhost, 127.0.0.1",
      port: portHint ?? 8081,
      webPort: 5173,
      startOnBoot: false,
    };
  },

  updateServerConfig: async (
    patch: {
      enabled?: boolean;
      host?: string;
      allowedHosts?: string;
      port?: number;
      webPort?: number;
      startOnBoot?: boolean;
      projectDirectory?: string;
    },
    portHint?: number,
  ): Promise<{
    online: boolean;
    ok?: boolean;
    status?: number;
    error?: string;
    enabled: boolean;
    host?: string;
    activeHost?: string;
    allowedHosts?: string;
    port: number;
    activePort?: number;
    webPort?: number;
    activeWebPort?: number;
    startOnBoot: boolean;
    projectDirectory?: string;
  }> => {
    const endpoints = buildHostEndpoints("/api/system/server-config", portHint);
    let lastHttpError: { status: number; error: string } | null = null;
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: "POST",
          credentials: "include",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(patch),
        });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && ct.includes("application/json")) {
          const data = (await res.json()) as {
            enabled: boolean;
            host?: string;
            activeHost?: string;
            allowedHosts?: string;
            port: number;
            activePort?: number;
            webPort?: number;
            activeWebPort?: number;
            startOnBoot: boolean;
            projectDirectory?: string;
          };
          return {
            online: true,
            ok: true,
            status: res.status,
            enabled: data.enabled,
            ...(data.host ? { host: data.host } : {}),
            ...(data.activeHost ? { activeHost: data.activeHost } : {}),
            ...(data.allowedHosts ? { allowedHosts: data.allowedHosts } : {}),
            port: data.port,
            ...(data.activePort !== undefined ? { activePort: data.activePort } : {}),
            ...(data.webPort !== undefined ? { webPort: data.webPort } : {}),
            ...(data.activeWebPort !== undefined ? { activeWebPort: data.activeWebPort } : {}),
            startOnBoot: data.startOnBoot,
            ...(data.projectDirectory ? { projectDirectory: data.projectDirectory } : {}),
          };
        }
        if (ct.includes("application/json")) {
          let errCode = `http_${res.status}`;
          try {
            const body = (await res.json()) as { error?: string; message?: string };
            errCode = body.error || body.message || errCode;
          } catch {
            /* ignore */
          }
          lastHttpError = { status: res.status, error: errCode };
          if (res.status === 401 || res.status === 403) {
            break;
          }
        }
      } catch {
        /* try next endpoint */
      }
    }
    return {
      online: lastHttpError !== null,
      ok: false,
      ...(lastHttpError ? { status: lastHttpError.status, error: lastHttpError.error } : {}),
      enabled: patch.enabled ?? true,
      ...(patch.host ? { host: patch.host } : {}),
      ...(patch.allowedHosts ? { allowedHosts: patch.allowedHosts } : {}),
      port: patch.port ?? portHint ?? 8081,
      ...(patch.webPort !== undefined ? { webPort: patch.webPort } : {}),
      startOnBoot: patch.startOnBoot ?? false,
      ...(patch.projectDirectory ? { projectDirectory: patch.projectDirectory } : {}),
    };
  },

  listSystemDirectories: async (
    dirPath?: string,
    portHint?: number,
  ): Promise<{
    online: boolean;
    currentPath: string;
    parentPath: string | null;
    homePath: string;
    directories: { name: string; path: string }[];
  }> => {
    const query = dirPath ? `?path=${encodeURIComponent(dirPath)}` : "";
    const endpoints = buildHostEndpoints(`/api/system/list-dirs${query}`, portHint);
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          credentials: "include",
          headers: authHeaders(),
        });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && ct.includes("application/json")) {
          const data = (await res.json()) as {
            currentPath: string;
            parentPath: string | null;
            homePath: string;
            directories: { name: string; path: string }[];
          };
          return {
            online: true,
            currentPath: data.currentPath,
            parentPath: data.parentPath,
            homePath: data.homePath,
            directories: data.directories,
          };
        }
      } catch {
        /* try next */
      }
    }
    return {
      online: false,
      currentPath: dirPath || "~/Documents/PubScript",
      parentPath: null,
      homePath: "~",
      directories: [],
    };
  },

  saveExportToDirectory: async (
    params: {
      directory: string;
      fileName: string;
      data: Uint8Array | string;
    },
    portHint?: number,
  ): Promise<{ savedOnServer: boolean; savedPath?: string }> => {
    const bytes =
      typeof params.data === "string"
        ? new TextEncoder().encode(params.data)
        : params.data;
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const base64Data = btoa(binary);

    const endpoints = buildHostEndpoints("/api/system/save-export", portHint);
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: "POST",
          credentials: "include",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            directory: params.directory,
            fileName: params.fileName,
            base64Data,
          }),
        });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && ct.includes("application/json")) {
          const out = (await res.json()) as { ok?: boolean; savedPath?: string };
          if (out.ok && out.savedPath) {
            return { savedOnServer: true, savedPath: out.savedPath };
          }
        }
      } catch {
        /* try next */
      }
    }
    return { savedOnServer: false };
  },

  getAbout: async (
    portHint?: number,
  ): Promise<{
    online: boolean;
    status?: number;
    error?: string;
    version?: string;
    gitSha?: string;
    gitBranch?: string;
    buildTime?: string;
    runtimeMode?: "desktop" | "docker" | "web";
    nodeVersion?: string;
  }> => {
    const endpoints = buildHostEndpoints("/api/system/about", portHint);
    let lastHttpError: { status: number; error: string } | null = null;
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          credentials: "include",
          headers: authHeaders(),
        });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && ct.includes("application/json")) {
          const data = (await res.json()) as {
            version?: string;
            gitSha?: string;
            gitBranch?: string;
            buildTime?: string;
            runtimeMode?: "desktop" | "docker" | "web";
            nodeVersion?: string;
          };
          return { online: true, status: res.status, ...data };
        }
        // Older server builds may not expose /api/system/about — fall back to /api/health
        if (res.status === 404) {
          const healthUrl = url.replace("/api/system/about", "/api/health");
          try {
            const hRes = await fetch(healthUrl, {
              credentials: "include",
              headers: authHeaders(),
            });
            const hCt = hRes.headers.get("content-type") ?? "";
            if (hRes.ok && hCt.includes("application/json")) {
              const hData = (await hRes.json()) as { ok?: boolean; version?: string };
              return {
                online: true,
                status: hRes.status,
                ...(hData.version ? { version: hData.version } : {}),
              };
            }
          } catch {
            /* ignore */
          }
        }
        if (ct.includes("application/json")) {
          let errCode = `http_${res.status}`;
          try {
            const body = (await res.json()) as { error?: string; message?: string };
            errCode = body.error || body.message || errCode;
          } catch {
            /* ignore */
          }
          lastHttpError = { status: res.status, error: errCode };
          if (res.status === 403) break;
        }
      } catch {
        /* try next */
      }
    }
    if (lastHttpError) {
      return { online: true, status: lastHttpError.status, error: lastHttpError.error };
    }
    return { online: false };
  },

  getHostSettings: async (
    portHint?: number,
  ): Promise<{
    online: boolean;
    status?: number;
    error?: string;
    runtimeMode?: "desktop" | "docker" | "web";
    shareWithClients: boolean;
    allowLocalAI: boolean;
    allowLocalFiles: boolean;
    updatedAt: string | null;
    general: Record<string, unknown> | null;
    ai: Record<string, unknown> | null;
  }> => {
    const endpoints = buildHostEndpoints("/api/system/host-settings", portHint);
    let lastHttpError: { status: number; error: string } | null = null;
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          credentials: "include",
          headers: authHeaders(),
        });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && ct.includes("application/json")) {
          const data = (await res.json()) as {
            runtimeMode?: "desktop" | "docker" | "web";
            shareWithClients?: boolean;
            allowLocalAI?: boolean;
            allowLocalFiles?: boolean;
            updatedAt?: string | null;
            general?: Record<string, unknown> | null;
            ai?: Record<string, unknown> | null;
          };
          return {
            online: true,
            status: res.status,
            ...(data.runtimeMode ? { runtimeMode: data.runtimeMode } : {}),
            shareWithClients: data.shareWithClients ?? true,
            allowLocalAI: data.allowLocalAI ?? false,
            allowLocalFiles: data.allowLocalFiles ?? false,
            updatedAt: data.updatedAt ?? null,
            general: data.general ?? null,
            ai: data.ai ?? null,
          };
        }
        if (ct.includes("application/json")) {
          let errCode = `http_${res.status}`;
          try {
            const body = (await res.json()) as { error?: string; message?: string };
            errCode = body.error || body.message || errCode;
          } catch {
            /* ignore */
          }
          lastHttpError = { status: res.status, error: errCode };
          if (res.status === 401 || res.status === 403) {
            break;
          }
        }
      } catch {
        /* try next */
      }
    }
    return {
      online: lastHttpError !== null,
      ...(lastHttpError ? { status: lastHttpError.status, error: lastHttpError.error } : {}),
      shareWithClients: false,
      allowLocalAI: false,
      allowLocalFiles: false,
      updatedAt: null,
      general: null,
      ai: null,
    };
  },

  saveHostSettings: async (
    payload: {
      shareWithClients?: boolean;
      allowLocalAI?: boolean;
      allowLocalFiles?: boolean;
      general?: Record<string, unknown>;
      ai?: Record<string, unknown>;
    },
    portHint?: number,
  ): Promise<{
    online: boolean;
    ok?: boolean;
    status?: number;
    error?: string;
    updatedAt: string | null;
  }> => {
    const endpoints = buildHostEndpoints("/api/system/host-settings", portHint);
    let lastHttpError: { status: number; error: string } | null = null;
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: "POST",
          credentials: "include",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && ct.includes("application/json")) {
          const data = (await res.json()) as { ok?: boolean; updatedAt?: string | null };
          if (data.ok) {
            return { online: true, ok: true, status: res.status, updatedAt: data.updatedAt ?? null };
          }
        }
        if (ct.includes("application/json")) {
          let errCode = `http_${res.status}`;
          try {
            const body = (await res.json()) as { error?: string; message?: string };
            errCode = body.error || body.message || errCode;
          } catch {
            /* ignore */
          }
          lastHttpError = { status: res.status, error: errCode };
          if (res.status === 401 || res.status === 403) {
            break;
          }
        }
      } catch {
        /* try next */
      }
    }
    return {
      online: lastHttpError !== null,
      ok: false,
      ...(lastHttpError ? { status: lastHttpError.status, error: lastHttpError.error } : {}),
      updatedAt: null,
    };
  },

  listHostFiles: async (
    dirPath?: string,
    portHint?: number,
  ): Promise<{
    online: boolean;
    currentPath: string;
    parentPath: string | null;
    homePath: string;
    directories: { name: string; path: string }[];
    files: { name: string; path: string; size: number; ext: string }[];
  }> => {
    const query = dirPath ? `?path=${encodeURIComponent(dirPath)}` : "";
    const endpoints = buildHostEndpoints(`/api/system/list-files${query}`, portHint);
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          credentials: "include",
          headers: authHeaders(),
        });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && ct.includes("application/json")) {
          const data = (await res.json()) as {
            currentPath: string;
            parentPath: string | null;
            homePath: string;
            directories: { name: string; path: string }[];
            files: { name: string; path: string; size: number; ext: string }[];
          };
          return {
            online: true,
            currentPath: data.currentPath,
            parentPath: data.parentPath,
            homePath: data.homePath,
            directories: data.directories ?? [],
            files: data.files ?? [],
          };
        }
      } catch {
        /* try next */
      }
    }
    return {
      online: false,
      currentPath: dirPath || "~/Documents/PubScript",
      parentPath: null,
      homePath: "~",
      directories: [],
      files: [],
    };
  },

  readHostImportFile: async (
    filePath: string,
    portHint?: number,
  ): Promise<{ ok: boolean; fileName?: string; bytes?: Uint8Array; error?: string }> => {
    const endpoints = buildHostEndpoints("/api/system/read-import-file", portHint);
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: "POST",
          credentials: "include",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ path: filePath }),
        });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && ct.includes("application/json")) {
          const data = (await res.json()) as {
            ok?: boolean;
            fileName?: string;
            base64Data?: string;
          };
          if (data.ok && data.fileName && typeof data.base64Data === "string") {
            const bin = atob(data.base64Data);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) {
              bytes[i] = bin.charCodeAt(i);
            }
            return { ok: true, fileName: data.fileName, bytes };
          }
        } else if (ct.includes("application/json")) {
          const err = (await res.json()) as { error?: string; message?: string };
          return { ok: false, error: err.message || err.error || `HTTP ${res.status}` };
        }
      } catch {
        /* try next */
      }
    }
    return { ok: false, error: "Could not reach host server to read file." };
  },

  oidcConfig: async (): Promise<{ enabled: boolean; displayName: string }> => {
    try {
      const res = await fetch(`${BASE}/api/auth/oidc/config`, { credentials: "include" });
      if (res.ok) {
        return (await res.json()) as { enabled: boolean; displayName: string };
      }
    } catch {
      /* ignore */
    }
    return { enabled: false, displayName: "PocketID" };
  },

  adminGetOidc: () =>
    request<{
      enabled: boolean;
      displayName: string;
      issuerUrl: string;
      clientId: string;
      hasClientSecret: boolean;
      scopes: string;
      autoProvision: boolean;
      redirectUri: string;
      defaultCallbackUrl: string;
      envManaged: boolean;
    }>("/api/admin/oidc"),

  adminUpdateOidc: (payload: {
    enabled?: boolean;
    displayName?: string;
    issuerUrl?: string;
    clientId?: string;
    clientSecret?: string;
    clearClientSecret?: boolean;
    scopes?: string;
    autoProvision?: boolean;
    redirectUri?: string;
  }) =>
    request<{
      ok: boolean;
      enabled: boolean;
      displayName: string;
      issuerUrl: string;
      clientId: string;
      hasClientSecret: boolean;
      scopes: string;
      autoProvision: boolean;
      redirectUri: string;
      envManaged: boolean;
    }>("/api/admin/oidc", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  adminTestOidc: (issuerUrl?: string) =>
    request<{
      ok: boolean;
      issuer?: string;
      authorizationEndpoint?: string;
      tokenEndpoint?: string;
      userinfoEndpoint?: string | null;
      error?: string;
    }>("/api/admin/oidc/test", {
      method: "POST",
      body: JSON.stringify(issuerUrl ? { issuerUrl } : {}),
    }),
};
