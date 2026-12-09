import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import type { RowDataPacket } from "mysql2/promise";
import { setupTestDb, getTestPool, teardownTestDb, resetToSeed } from "./setup";
import { buildApp } from "../src/app";
import { adminToken, ADMIN_COOKIE } from "../src/lib/auth";
import { createS3Presigner, type UploadPresigner } from "../src/lib/s3";
import type { Env } from "../src/env";

let pool: ReturnType<typeof getTestPool>;

beforeAll(async () => {
  await setupTestDb();
  pool = getTestPool();
});

afterAll(async () => {
  await resetToSeed();
  await teardownTestDb();
});

const env: Env = {
  adminPassword: "secret-admin",
  adminSessionSecret: "test-secret",
  shippingFlatFee: 15000,
  bankName: "BCA",
  bankAccountNumber: "1234567890",
  bankAccountHolder: "PT Test",
  s3Bucket: "maranatha",
  s3Region: "us-east-1",
  s3Endpoint: "http://localhost:9000",
  s3PublicBaseUrl: "http://localhost:9000/maranatha",
  awsAccessKeyId: "test",
  awsSecretAccessKey: "test",
};

const cookie = `${ADMIN_COOKIE}=${adminToken(env.adminSessionSecret)}`;

describe("admin products (auth guard)", () => {
  test("all admin product endpoints require cookie", async () => {
    const app = buildApp({ pool, env, uploads: createS3Presigner(env) });
    const checks = [
      app.request("/api/admin/products"),
      app.request("/api/admin/products", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      app.request("/api/admin/products/1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      app.request("/api/admin/uploads/presign", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ filename: "a.png", contentType: "image/png" }),
      }),
    ];
    for (const p of checks) {
      const res = await p;
      expect(res.status).toBe(401);
    }
  });
});

describe("admin products CRUD", () => {
  test("create -> 201, appears in admin list and public list", async () => {
    const app = buildApp({ pool, env, uploads: createS3Presigner(env) });
    const res = await app.request("/api/admin/products", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        name: "Produk Uji",
        description: "deskripsi produk uji",
        price: 77000,
        stock: 5,
        imageUrl: "https://images.unsplash.com/photo-999?w=800",
      }),
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { id: number };
    expect(created.id).toBeGreaterThan(0);

    const adminList = (await (
      await app.request("/api/admin/products", { headers: { cookie } })
    ).json()) as { items: { name: string }[] };
    expect(adminList.items.some((p) => p.name === "Produk Uji")).toBe(true);

    const publicList = (await (await app.request("/api/products")).json()) as {
      items: { name: string }[];
    };
    expect(publicList.items.some((p) => p.name === "Produk Uji")).toBe(true);
  });

  test("create without name -> 400", async () => {
    const app = buildApp({ pool, env, uploads: createS3Presigner(env) });
    const res = await app.request("/api/admin/products", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ description: "x", price: 1, stock: 1, imageUrl: "https://x.co/a.png" }),
    });
    expect(res.status).toBe(400);
  });

  test("patch price/stock/isActive; unknown id -> 404", async () => {
    const app = buildApp({ pool, env, uploads: createS3Presigner(env) });
    const created = (await (
      await app.request("/api/admin/products", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          name: `Produk Patch ${crypto.randomUUID().slice(0, 8)}`,
          description: "x",
          price: 1000,
          stock: 1,
          imageUrl: "https://images.unsplash.com/photo-patch?w=800",
        }),
      })
    ).json()) as { id: number };
    const id = created.id;

    const res = await app.request(`/api/admin/products/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ price: 88000, stock: 3, isActive: false }),
    });
    expect(res.status).toBe(200);
    const [[row]] = await pool.query<(RowDataPacket & { price: number; stock: number; is_active: number })[]>(
      "SELECT price, stock, is_active FROM products WHERE id = ?",
      [id]
    );
    expect(row!.price).toBe(88000);
    expect(row!.stock).toBe(3);
    expect(row!.is_active).toBe(0);

    // inaktif hilang dari publik tapi masih di admin
    const publicList = (await (await app.request("/api/products")).json()) as {
      items: { id: number }[];
    };
    expect(publicList.items.some((p) => p.id === id)).toBe(false);
    const adminList = (await (
      await app.request("/api/admin/products", { headers: { cookie } })
    ).json()) as { items: { id: number }[] };
    expect(adminList.items.some((p) => p.id === id)).toBe(true);

    const res404 = await app.request("/api/admin/products/99999", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ price: 1 }),
    });
    expect(res404.status).toBe(404);
  });

  test("update product reflects new values in public list & detail; archive hides from public and unarchive restores", async () => {
    await resetToSeed();
    const app = buildApp({ pool, env, uploads: createS3Presigner(env) });

    const createRes = await app.request("/api/admin/products", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        name: "Produk Awal",
        description: "Deskripsi awal",
        price: 50000,
        stock: 10,
        imageUrl: "https://images.unsplash.com/photo-1?w=800",
      }),
    });
    expect(createRes.status).toBe(201);
    const { id } = (await createRes.json()) as { id: number };

    // Update field produk sambil tetap aktif
    const patchRes = await app.request(`/api/admin/products/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        name: "Produk Diperbarui",
        description: "Deskripsi baru",
        price: 75000,
        stock: 15,
        imageUrl: "https://images.unsplash.com/photo-2?w=800",
      }),
    });
    expect(patchRes.status).toBe(200);

    const publicList = (await (await app.request("/api/products")).json()) as {
      items: { id: number; name: string; description: string; price: number; stock: number; imageUrl: string }[];
    };
    const found = publicList.items.find((p) => p.id === id);
    expect(found).toEqual({
      id,
      name: "Produk Diperbarui",
      description: "Deskripsi baru",
      price: 75000,
      stock: 15,
      imageUrl: "https://images.unsplash.com/photo-2?w=800",
      isActive: true,
    } as typeof found);

    const detailRes = await app.request(`/api/products/${id}`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as { name: string; price: number };
    expect(detail.name).toBe("Produk Diperbarui");
    expect(detail.price).toBe(75000);

    // Arsipkan -> hilang dari list & detail publik, tetap ada di list admin
    const archiveRes = await app.request(`/api/admin/products/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ isActive: false }),
    });
    expect(archiveRes.status).toBe(200);

    const publicAfterArchive = (await (await app.request("/api/products")).json()) as {
      items: { id: number }[];
    };
    expect(publicAfterArchive.items.some((p) => p.id === id)).toBe(false);
    expect((await app.request(`/api/products/${id}`)).status).toBe(404);

    const adminAfterArchive = (await (
      await app.request("/api/admin/products", { headers: { cookie } })
    ).json()) as { items: { id: number; isActive: boolean }[] };
    const adminItem = adminAfterArchive.items.find((p) => p.id === id);
    expect(adminItem?.isActive).toBe(false);

    // Aktifkan kembali -> muncul lagi di list & detail publik
    const unarchiveRes = await app.request(`/api/admin/products/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ isActive: true }),
    });
    expect(unarchiveRes.status).toBe(200);
    const publicAfterUnarchive = (await (await app.request("/api/products")).json()) as {
      items: { id: number }[];
    };
    expect(publicAfterUnarchive.items.some((p) => p.id === id)).toBe(true);
    expect((await app.request(`/api/products/${id}`)).status).toBe(200);
  });
});

describe("POST /api/admin/uploads/presign", () => {
  test("rejects non-whitelisted content type", async () => {
    const app = buildApp({ pool, env, uploads: createS3Presigner(env) });
    const res = await app.request("/api/admin/uploads/presign", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ filename: "evil.html", contentType: "text/html" }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("INVALID_CONTENT_TYPE");
  });

  test("returns upload url, fields with size limit, and public url with uuid key", async () => {
    const app = buildApp({ pool, env, uploads: createS3Presigner(env) });
    const res = await app.request("/api/admin/uploads/presign", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ filename: "kaos.png", contentType: "image/png" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      uploadUrl: string;
      fields: Record<string, string>;
      publicUrl: string;
    };
    expect(body.uploadUrl).toContain("localhost:9000");
    expect(body.uploadUrl).toContain("maranatha");
    const policy = Buffer.from(body.fields.Policy ?? "", "base64").toString();
    expect(policy).toContain("content-length-range");
    expect(policy).toContain("image/png");
    expect(body.publicUrl).toMatch(/^http:\/\/localhost:9000\/maranatha\/products\/[a-f0-9-]{36}-kaos\.png$/);
  });
});
