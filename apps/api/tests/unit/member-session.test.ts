import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import {
  MEMBER_COOKIE,
  clearMemberCookie,
  memberIdFromCookie,
  memberToken,
  setMemberCookie,
} from "../../src/lib/member-session";
import type { Env } from "../../src/env";

const mockEnv = {
  adminSessionSecret: "test-secret-key",
} as Env;

describe("member-session", () => {
  describe("memberToken", () => {
    test("deterministik untuk secret dan memberId yang sama", () => {
      expect(memberToken("secret", 5)).toBe(memberToken("secret", 5));
    });

    test("berbeda untuk memberId yang berbeda", () => {
      expect(memberToken("secret", 1)).not.toBe(memberToken("secret", 2));
    });

    test("berbeda untuk secret yang berbeda", () => {
      expect(memberToken("secret-a", 1)).not.toBe(memberToken("secret-b", 1));
    });
  });

  describe("memberIdFromCookie, setMemberCookie, clearMemberCookie", () => {
    const app = new Hono();
    app.post("/set/:id", (c) => {
      setMemberCookie(c, mockEnv, Number(c.req.param("id")));
      return c.json({ ok: true });
    });
    app.post("/clear", (c) => {
      clearMemberCookie(c);
      return c.json({ ok: true });
    });
    app.get("/me", (c) => {
      const id = memberIdFromCookie(c, mockEnv);
      return c.json({ id });
    });

    test("mengembalikan null jika tidak ada cookie", async () => {
      const res = await app.request("/me");
      expect(await res.json()).toEqual({ id: null });
    });

    test("mengembalikan null jika token tidak valid", async () => {
      const res = await app.request("/me", {
        headers: { Cookie: `${MEMBER_COOKIE}=token-ngawur` },
      });
      expect(await res.json()).toEqual({ id: null });
    });

    test("mengembalikan memberId yang sesuai untuk cookie valid", async () => {
      const token = memberToken(mockEnv.adminSessionSecret, 42);
      const res = await app.request("/me", {
        headers: { Cookie: `${MEMBER_COOKIE}=${token}` },
      });
      expect(await res.json()).toEqual({ id: 42 });
    });

    test("setMemberCookie mengatur header Set-Cookie", async () => {
      const res = await app.request("/set/7", { method: "POST" });
      const cookie = res.headers.get("set-cookie");
      expect(cookie).toContain(`${MEMBER_COOKIE}=${memberToken(mockEnv.adminSessionSecret, 7)}`);
      expect(cookie).toContain("HttpOnly");
    });

    test("clearMemberCookie menghapus cookie", async () => {
      const res = await app.request("/clear", { method: "POST" });
      const cookie = res.headers.get("set-cookie");
      expect(cookie).toContain(`${MEMBER_COOKIE}=;`);
      expect(cookie).toContain("Max-Age=0");
    });
  });
});