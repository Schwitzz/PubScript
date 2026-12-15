import { describe, it, expect, afterEach } from "vitest";
process.env.PUBSCRIPT_DB = ":memory:";
import { buildApp } from "./index.js";

afterEach(async () => {
  // Each test boots its own server; close it to free the DB handle.
  // (No shared server state is asserted across tests.)
});

describe("server config", () => {
  it("exposes sensible defaults", async () => {
    const { config } = await import("./config.js");
    expect(config.port).toBe(8080);
    expect(config.version).toBeTruthy();
    expect(typeof config.dbPath).toBe("string");
  });
});

describe("health endpoint", () => {
  it("reports ok and db up", async () => {
    const app = await buildApp();
    try {
      const res = await app.inject({ method: "GET", url: "/api/health" });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.ok).toBe(true);
      expect(body.db).toBe("up");
      expect(body.version).toBeTruthy();
    } finally {
      await app.close();
    }
  });
});

describe("admin endpoints", () => {
  it("bootstraps admin session and manages users (create, list, disable/enable, role, delete)", async () => {
    const app = await buildApp();
    try {
      const bootRes = await app.inject({ method: "POST", url: "/api/auth/bootstrap-admin" });
      expect(bootRes.statusCode).toBe(200);
      const { token } = bootRes.json() as { token: string };
      expect(token).toBeTruthy();
      const headers = { authorization: `Bearer ${token}` };

      const statsRes = await app.inject({ method: "GET", url: "/api/admin/stats", headers });
      expect(statsRes.statusCode).toBe(200);
      expect(statsRes.json().users).toBeGreaterThanOrEqual(1);

      const testEmail = `author-${Date.now()}@example.com`;
      const createRes = await app.inject({
        method: "POST",
        url: "/api/admin/users",
        headers,
        payload: {
          email: testEmail,
          displayName: "Test Author",
          role: "author",
          password: "password123",
        },
      });
      expect(createRes.statusCode).toBe(200);
      const created = createRes.json() as { id: string; disabled: boolean; role: string };
      expect(created.disabled).toBe(false);
      expect(created.role).toBe("author");

      const listRes = await app.inject({ method: "GET", url: "/api/admin/users", headers });
      expect(listRes.statusCode).toBe(200);
      expect((listRes.json() as Array<{ id: string }>).some((u) => u.id === created.id)).toBe(true);

      // Disable user, then re-enable user
      const disableRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/users/${created.id}`,
        headers,
        payload: { disabled: true },
      });
      expect(disableRes.statusCode).toBe(200);
      expect(disableRes.json().disabled).toBe(true);

      const enableRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/users/${created.id}`,
        headers,
        payload: { disabled: false, role: "admin" },
      });
      expect(enableRes.statusCode).toBe(200);
      expect(enableRes.json().disabled).toBe(false);
      expect(enableRes.json().role).toBe("admin");

      const delRes = await app.inject({
        method: "DELETE",
        url: `/api/admin/users/${created.id}`,
        headers,
      });
      expect(delRes.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("enforces first-install setup lock, login authentication, and protected system routes", async () => {
    const app = await buildApp();
    try {
      // Unauthenticated system config request must be rejected with 401
      const unauthSys = await app.inject({ method: "GET", url: "/api/system/server-config" });
      expect(unauthSys.statusCode).toBe(401);

      // Clear any users so we test fresh first-install state
      app.db.prepare("DELETE FROM sessions").run();
      app.db.prepare("DELETE FROM project_shares").run();
      app.db.prepare("DELETE FROM projects").run();
      app.db.prepare("DELETE FROM users").run();

      const statusBefore = await app.inject({ method: "GET", url: "/api/auth/status" });
      expect(statusBefore.statusCode).toBe(200);
      expect(statusBefore.json()).toEqual({
        initialized: false,
        authenticated: false,
        user: null,
        isMobileClient: false,
      });

      const mobileStatus = await app.inject({
        method: "GET",
        url: "/api/auth/status",
        headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148" },
      });
      expect(mobileStatus.headers["x-pubscript-client"]).toBe("mobile");
      expect((mobileStatus.json() as { isMobileClient: boolean }).isMobileClient).toBe(true);

      const setupRes = await app.inject({
        method: "POST",
        url: "/api/auth/setup",
        payload: {
          email: "owner@example.com",
          displayName: "Studio Owner",
          password: "StrongPassword!2026",
        },
      });
      expect(setupRes.statusCode).toBe(200);
      const { token, user } = setupRes.json() as { token: string; user: { role: string } };
      expect(token).toBeTruthy();
      expect(user.role).toBe("admin");

      // Second setup attempt must be forbidden once initialized
      const secondSetup = await app.inject({
        method: "POST",
        url: "/api/auth/setup",
        payload: {
          email: "attacker@example.com",
          displayName: "Attacker",
          password: "StrongPassword!2026",
        },
      });
      expect(secondSetup.statusCode).toBe(403);

      // Login with wrong password must fail with 401
      const badLogin = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: "owner@example.com", password: "wrongpassword" },
      });
      expect(badLogin.statusCode).toBe(401);

      // Login with valid password succeeds
      const goodLogin = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: "owner@example.com", password: "StrongPassword!2026" },
      });
      expect(goodLogin.statusCode).toBe(200);

      // System config works with valid auth token
      const authSys = await app.inject({
        method: "GET",
        url: "/api/system/server-config",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(authSys.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});

describe("AI host streaming proxy", () => {
  it("streams reasoning and text events via /api/ai/chat/stream and discovers models via /api/ai/models", async () => {
    const app = await buildApp();
    const originalFetch = globalThis.fetch;
    try {
      const bootRes = await app.inject({ method: "POST", url: "/api/auth/bootstrap-admin" });
      const { token } = bootRes.json() as { token: string };
      const headers = { authorization: `Bearer ${token}` };

      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.endsWith("/models")) {
          return new Response(
            JSON.stringify({ data: [{ id: "deepseek-r1:8b" }, { id: "qwen3:8b" }] }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "Thinking first..." } }] })}\n\n`,
              ),
            );
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ choices: [{ delta: { content: "<think>More thought</think>Edited prose." } }] })}\n\n`,
              ),
            );
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          },
        });
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }) as typeof fetch;

      const modelsRes = await app.inject({
        method: "POST",
        url: "/api/ai/models",
        headers,
        payload: { baseUrl: "http://localhost:11434/v1" },
      });
      expect(modelsRes.statusCode).toBe(200);
      expect(modelsRes.json().models).toEqual(["deepseek-r1:8b", "qwen3:8b"]);

      const streamRes = await app.inject({
        method: "POST",
        url: "/api/ai/chat/stream",
        headers,
        payload: {
          kind: "openai-compatible",
          baseUrl: "http://localhost:11434/v1",
          model: "deepseek-r1:8b",
          messages: [{ role: "user", content: "Review line 1" }],
          thinking: { enabled: true, effort: "medium" },
        },
      });
      expect(streamRes.statusCode).toBe(200);
      expect(streamRes.headers["content-type"]).toContain("text/event-stream");
      expect(streamRes.headers["content-encoding"]).toBe("identity");
      expect(streamRes.headers["x-accel-buffering"]).toBe("no");
      expect(streamRes.body).toContain('"type":"status","status":"thinking"');
      expect(streamRes.body).toContain('"type":"reasoning","reasoning":"Thinking first..."');
      expect(streamRes.body).toContain('"type":"reasoning","reasoning":"More thought"');
      expect(streamRes.body).toContain('"type":"text","text":"Edited prose."');
      expect(streamRes.body).toContain("data: [DONE]");
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });
});

describe("AI WebSocket streaming proxy", () => {
  it("streams status/reasoning/text/done frames over /api/ai/ws", async () => {
    const app = await buildApp();
    const originalFetch = globalThis.fetch;
    try {
      const bootRes = await app.inject({ method: "POST", url: "/api/auth/bootstrap-admin" });
      const { token } = bootRes.json() as { token: string };

      // Mock the upstream provider with an SSE stream.
      globalThis.fetch = (async () => {
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "WS thinking..." } }] })}\n\n`,
              ),
            );
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ choices: [{ delta: { content: "WS reply." } }] })}\n\n`,
              ),
            );
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          },
        });
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }) as typeof fetch;

      await app.listen({ port: 0, host: "127.0.0.1" });
      const addr = app.server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      const wsUrl = `ws://127.0.0.1:${port}/api/ai/ws?token=${encodeURIComponent(token)}`;

      const { WebSocket } = await import("ws");
      const ws = new WebSocket(wsUrl);
      const events: Array<Record<string, unknown>> = [];
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("WS stream timed out")), 5000);
        ws.on("message", (data) => {
          const ev = JSON.parse(String(data)) as Record<string, unknown>;
          events.push(ev);
          if (ev.type === "done") {
            clearTimeout(timer);
            resolve();
          }
        });
        ws.on("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
        ws.on("open", () => {
          ws.send(
            JSON.stringify({
              type: "start",
              payload: {
                kind: "openai-compatible",
                baseUrl: "http://localhost:11434/v1",
                model: "test-model",
                messages: [{ role: "user", content: "hi" }],
                stream: true,
              },
            }),
          );
        });
      });

      const types = events.map((e) => e.type);
      expect(types).toContain("status");
      expect(types).toContain("reasoning");
      expect(types).toContain("text");
      expect(types).toContain("done");
      expect(events.find((e) => e.type === "reasoning")?.reasoning).toBe("WS thinking...");
      expect(events.find((e) => e.type === "text")?.text).toBe("WS reply.");
      ws.close();
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it("closes with 4401 when the start frame carries an invalid token", async () => {
    const app = await buildApp();
    try {
      await app.listen({ port: 0, host: "127.0.0.1" });
      const addr = app.server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      const wsUrl = `ws://127.0.0.1:${port}/api/ai/ws`;

      const { WebSocket } = await import("ws");
      const ws = new WebSocket(wsUrl);
      const closeCode = await new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("WS close timed out")), 5000);
        ws.on("close", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
        ws.on("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
        ws.on("open", () => {
          ws.send(
            JSON.stringify({
              type: "start",
              token: "not-a-valid-session-token",
              payload: {
                kind: "openai-compatible",
                baseUrl: "http://localhost:11434/v1",
                model: "test-model",
                messages: [{ role: "user", content: "hi" }],
                stream: true,
              },
            }),
          );
        });
      });
      expect(closeCode).toBe(4401);
    } finally {
      await app.close();
    }
  });
});

describe("Host settings sync & host file import (Issue #14)", () => {
  it("persists and returns host-shared general/AI settings and reads importable host files", async () => {
    const app = await buildApp();
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const tempDir = mkdtempSync(join(tmpdir(), "pubscript-import-test-"));
    const sampleFile = join(tempDir, "draft.md");
    writeFileSync(sampleFile, "# Chapter 1\n\nIt was a dark and stormy night.\n", "utf8");

    try {
      const bootRes = await app.inject({ method: "POST", url: "/api/auth/bootstrap-admin" });
      const { token } = bootRes.json() as { token: string };
      const auth = { authorization: `Bearer ${token}` };

      const saveRes = await app.inject({
        method: "POST",
        url: "/api/system/host-settings",
        headers: auth,
        payload: {
          shareWithClients: true,
          general: { theme: "parchment", uiPreset: "standard" },
          ai: { activeProviderId: "ollama", activeModel: "qwen4:35b" },
        },
      });
      expect(saveRes.statusCode).toBe(200);
      expect(saveRes.json().ok).toBe(true);

      const getRes = await app.inject({
        method: "GET",
        url: "/api/system/host-settings",
        headers: auth,
      });
      expect(getRes.statusCode).toBe(200);
      const body = getRes.json() as {
        shareWithClients: boolean;
        general: { theme: string };
        ai: { activeModel: string };
      };
      expect(body.shareWithClients).toBe(true);
      expect(body.general.theme).toBe("parchment");
      expect(body.ai.activeModel).toBe("qwen4:35b");

      const listRes = await app.inject({
        method: "GET",
        url: `/api/system/list-files?path=${encodeURIComponent(tempDir)}`,
        headers: auth,
      });
      expect(listRes.statusCode).toBe(200);
      const listed = listRes.json() as { files: Array<{ name: string; path: string }> };
      expect(listed.files.some((f) => f.name === "draft.md")).toBe(true);

      const readRes = await app.inject({
        method: "POST",
        url: "/api/system/read-import-file",
        headers: auth,
        payload: { path: sampleFile },
      });
      expect(readRes.statusCode).toBe(200);
      const fileData = readRes.json() as { ok: boolean; fileName: string; base64Data: string };
      expect(fileData.ok).toBe(true);
      expect(fileData.fileName).toBe("draft.md");
      expect(Buffer.from(fileData.base64Data, "base64").toString("utf8")).toContain(
        "dark and stormy night",
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
      await app.close();
    }
  });
});
