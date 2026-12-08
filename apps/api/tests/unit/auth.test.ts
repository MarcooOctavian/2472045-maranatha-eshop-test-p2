import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import {
  ADMIN_COOKIE,
  adminCookieOptions,
  adminPasswordMatches,
  adminToken,
  clearAdminCookie,
  requireAdmin,
  setAdminCookie,
} from "../../src/lib/auth";
import type { Env } from "../../src/env";

const mockEnv = {
  adminSessionSecret: "test-secret-key",
} as Env;

describe("auth", () => {
  describe("adminToken", () => {
    test("deterministik untuk secret yang sama", () => {
      expect(adminToken("secret-a")).toBe(adminToken("secret-a"));
    });

    test("menghasilkan token berbeda untuk secret yang berbeda", () => {
      expect(adminToken("secret-a")).not.toBe(adminToken("secret-b"));
    });
  });

  describe("adminPasswordMatches", () => {
    test("true jika password sama persis", () => {
      expect(adminPasswordMatches("rahasia123", "rahasia123")).toBe(true);
    });

    test("false jika password salah dengan panjang sama", () => {
      expect(adminPasswordMatches("rahasia124", "rahasia123")).toBe(false);
    });

    test("false jika panjang password berbeda", () => {
      expect(adminPasswordMatches("pendek", "rahasia123")).toBe(false);
    });
  });

  describe("adminCookieOptions", () => {
    test("mengembalikan konfigurasi cookie yang benar", () => {
      const opts = adminCookieOptions(mockEnv);
      expect(opts.path).toBe("/");
      expect(opts.httpOnly).toBe(true);
      expect(opts.sameSite).toBe("Lax");
      expect(opts.maxAge).toBe(8 * 60 * 60);
    });
  });

  describe("requireAdmin, setAdminCookie, clearAdminCookie", () => {
    const app = new Hono();
    app.post("/login", (c) => {
      setAdminCookie(c, mockEnv);
      return c.json({ ok: true });
    });
    app.post("/logout", (c) => {
      clearAdminCookie(c);
      return c.json({ ok: true });
    });
    app.get("/protected", requireAdmin(mockEnv), (c) => c.json({ secret: "data" }));

    test("menolak request tanpa cookie dengan 401", async () => {
      const res = await app.request("/protected");
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "UNAUTHORIZED" });
    });

    test("menolak request dengan cookie tidak valid dengan 401", async () => {
      const res = await app.request("/protected", {
        headers: { Cookie: `${ADMIN_COOKIE}=token-palsu` },
      });
      expect(res.status).toBe(401);
    });

    test("mengizinkan request dengan cookie valid", async () => {
      const validToken = adminToken(mockEnv.adminSessionSecret);
      const res = await app.request("/protected", {
        headers: { Cookie: `${ADMIN_COOKIE}=${validToken}` },
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ secret: "data" });
    });

    test("setAdminCookie mengatur header Set-Cookie", async () => {
      const res = await app.request("/login", { method: "POST" });
      const cookie = res.headers.get("set-cookie");
      expect(cookie).toContain(`${ADMIN_COOKIE}=${adminToken(mockEnv.adminSessionSecret)}`);
      expect(cookie).toContain("HttpOnly");
    });

    test("clearAdminCookie menghapus cookie", async () => {
      const res = await app.request("/logout", { method: "POST" });
      const cookie = res.headers.get("set-cookie");
      expect(cookie).toContain(`${ADMIN_COOKIE}=;`);
      expect(cookie).toContain("Max-Age=0");
    });
  });
});