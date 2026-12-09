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
