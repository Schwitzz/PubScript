import { describe, it, expect, afterEach } from "vitest";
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
});
