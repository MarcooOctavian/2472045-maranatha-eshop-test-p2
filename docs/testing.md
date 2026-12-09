# Panduan Testing — Maranatha

Dokumentasi ini menjelaskan peta test, cara menjalankan, pola penulisan test baru, konvensi struktur, kontrak error API, dan pemecahan masalah umum di repositori **Maranatha**.

---

## 1. Peta Test

| File Test | Apa yang Diuji | Jenis | Kebutuhan |
|---|---|---|---|
| `apps/api/tests/unit/auth.test.ts` | `adminToken`, `adminPasswordMatches`, `adminCookieOptions`, middleware `requireAdmin`, `setAdminCookie`, `clearAdminCookie` | Unit | Tidak ada |
| `apps/api/tests/unit/create-order-schema.test.ts` | Skema Zod `createOrderSchema` (`packages/shared`): validasi email, nama, telepon, alamat, `qty` (1–99), `productId > 0`, strip field ekstra | Unit | Tidak ada |
| `apps/api/tests/unit/env.test.ts` | `envFromProcess`: parsing env wajib, default env opsional, error `env <KEY> is required` | Unit | Tidak ada |
| `apps/api/tests/unit/member-session.test.ts` | `memberToken`, `memberIdFromCookie`, `setMemberCookie`, `clearMemberCookie` | Unit | Tidak ada |
| `apps/api/tests/unit/order-code.test.ts` | `generateOrderCode`: format `ORD-` + 8 karakter, tanpa `I/O/0/1`, keunikan | Unit | Tidak ada |
| `apps/api/tests/unit/s3.test.ts` | `createS3Presigner`: whitelist content-type, struktur presigned POST, mode dengan/tanpa `s3Endpoint` | Unit | Tidak ada |
| `apps/api/tests/admin-auth.test.ts` | Login admin (`POST /api/admin/login`), proteksi `requireAdmin`, token secret berbeda, logout | Integration | MySQL test (`:3308`) |
| `apps/api/tests/admin-orders.test.ts` | Auth guard admin orders, approve (`pending` → `paid`, decrement stok, `INVALID_STATE`, `OUT_OF_STOCK`), cancel, filter status, ISO string `createdAt`/`paidAt` | Integration | MySQL test (`:3308`) |
| `apps/api/tests/admin-products.test.ts` | Auth guard admin products, CRUD produk, update tampil di publik, arsip & aktifkan kembali, presign upload S3 | Integration | MySQL test (`:3308`) |
| `apps/api/tests/db.test.ts` | Skema & seed DB (8 produk aktif, member demo), idempotensi `seed()`, constraint unik `orders.code` | Integration | MySQL test (`:3308`) |
| `apps/api/tests/member-auth.test.ts` | Register member, validasi password, login, `GET /api/auth/me`, logout | Integration | MySQL test (`:3308`) |
| `apps/api/tests/orders.test.ts` | Checkout guest & member (`member_id`), kalkulasi total di server, retry kolisi `ER_DUP_ENTRY`, `PRODUCT_UNAVAILABLE`, `OUT_OF_STOCK`, edge `qty` 99/100 & `productId <= 0`, `GET /api/orders/:code` | Integration | MySQL test (`:3308`) |
| `apps/api/tests/products.test.ts` | `GET /api/products` (hanya aktif), `GET /api/products/:id` (200/404), `GET /health` | Integration | MySQL test (`:3308`) |
| `apps/web/e2e/storefront.spec.ts` | SSR home & `/products`, cart + badge + reload (`localStorage`), checkout → `/order/:code`, admin approve → `paid`, register/login/logout member | E2E (Playwright) | MySQL dev (`:3306`, termigrasi + ter-seed), dev server (`bun run dev`), Chromium |
| `scripts/smoke.sh` | Uji cepat berbasis `curl` + `python3`: buat order → admin approve → status `paid` | E2E (Shell) | Server API + Web berjalan, DB ter-seed, `python3` |

---

## 2. Cara Menjalankan Test

### Prasyarat Database

Test integration API menggunakan container MySQL khusus test di port `3308` (terpisah dari database dev di port `3306`):

```bash
docker compose up -d mysql-test
```

Variabel lingkungan yang dipakai:
- `TEST_URL` di `apps/api/tests/setup.ts`: `mysql://root:root@localhost:3308/maranatha_test` (di-set ke `process.env.DATABASE_URL` oleh `setupTestDb()`).
- `DATABASE_URL_TEST` di `.env`: `mysql://root:root@localhost:3308/maranatha_test`.
- Untuk E2E Playwright (`apps/web`): `DATABASE_URL` di `.env` mengarah ke port `3306` (`mysql://root:root@localhost:3306/maranatha`) yang sudah termigrasi dan ter-seed, serta variabel env API (`ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `BANK_*`, `S3_*`) lengkap di `.env`.

### Perintah per Jenis Test

- **Semua unit + integration test API** (wajib dijalankan dari `apps/api`):
  ```bash
  cd apps/api && bun test
  ```
- **Hanya unit test** (tanpa butuh Docker/MySQL):
  ```bash
  cd apps/api && bun test tests/unit
  ```
- **Filter file test tertentu**:
  ```bash
  cd apps/api && bun test tests/orders.test.ts
  ```
- **E2E Playwright (`apps/web`)**:
  ```bash
  # Install Chromium (sekali saja; di Linux/CI tambahkan --with-deps)
  cd apps/web && bunx playwright install chromium

  # Jalankan suite E2E (otomatis menyalakan `bun run dev` via webServer config)
  cd apps/web && bunx playwright test
  ```
- **Typecheck API & Web**:
  ```bash
  # Semua workspace (API tsc + Web svelte-check) dari root
  bun run typecheck

  # Atau per workspace
  bun run --filter api typecheck
  bun run --filter web check
  ```

---

## 3. Cara Menulis Test Baru

### Pola Test API (`apps/api/tests/`)

Test integration API **selalu** memanggil aplikasi secara in-process lewat `buildApp({ pool, env, uploads })` dan `app.request(...)` tanpa membuka port jaringan. Isolasi state menggunakan `resetToSeed()` dari `apps/api/tests/setup.ts`, dan token sesi dipalsukan langsung memakai `adminToken` / `memberToken` tanpa round-trip login.

Contoh dari `apps/api/tests/admin-auth.test.ts`:

```ts
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { setupTestDb, getTestPool, teardownTestDb } from "./setup";
import { buildApp } from "../src/app";
import { adminToken, ADMIN_COOKIE } from "../src/lib/auth";
import type { Env } from "../src/env";

let pool: ReturnType<typeof getTestPool>;

beforeAll(async () => {
  await setupTestDb();
  pool = getTestPool();
});

afterAll(async () => {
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
  s3PublicBaseUrl: "http://localhost:9000/maranatha",
  awsAccessKeyId: "test",
  awsSecretAccessKey: "test",
};

describe("admin auth", () => {
  test("protected endpoint 401 without cookie", async () => {
    const app = buildApp({ pool, env });
    const res = await app.request("/api/admin/me");
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("UNAUTHORIZED");
  });

  test("protected endpoint 200 with valid cookie", async () => {
    const app = buildApp({ pool, env });
    const res = await app.request("/api/admin/me", {
      headers: { cookie: `${ADMIN_COOKIE}=${adminToken(env.adminSessionSecret)}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { role: string };
    expect(body.role).toBe("admin");
  });
});
```

Untuk test yang mengubah data di DB (insert/update produk atau order), panggil `await resetToSeed()` di awal test yang sensitif terhadap state atau di `afterAll` sebelum `teardownTestDb()` agar tidak memengaruhi file test lain (misalnya `db.test.ts`).

### Pola Test E2E Playwright (`apps/web/e2e/`)

Test E2E berinteraksi dengan UI nyata di browser melalui `page` dengan `baseURL: "http://localhost:5173"` (dikonfigurasi di `apps/web/playwright.config.ts`). Karena halaman SvelteKit dirender secara SSR lalu dihidrasi di client (`+layout.svelte` memanggil `member.refresh()` di `$effect`), tunggu hidrasi selesai sebelum klik tombol atau submit form:

```ts
async function waitForHydration(page: Page) {
  await expect(
    page
      .locator("header")
      .getByRole("link", { name: "Login" })
      .or(page.locator("header").getByRole("button", { name: "Logout" }))
  ).toBeVisible();
}
```

---

## 4. Konvensi Penamaan & Struktur

| Lokasi & Pola Nama | Cakupan | Aturan |
|---|---|---|
| `apps/api/tests/unit/*.test.ts` | Unit test murni untuk modul `src/lib/*`, `src/env.ts`, dan `packages/shared` | Satu file per modul; dilarang menyentuh DB, jaringan, atau mengimpor `src/index.ts`. |
| `apps/api/tests/*.test.ts` | Integration test route Hono + MySQL nyata (`:3308`) | Memakai `setupTestDb`, `resetToSeed`, `teardownTestDb`, `buildApp`, dan `app.request`. |
| `apps/web/e2e/*.spec.ts` | E2E test browser dengan Playwright | Menguji alur pengguna dari UI (tanpa assert state internal), memakai `*.spec.ts`. |

---

## 5. Kontrak Error API

Seluruh error API mengembalikan JSON berbentuk `{ error: "CODE" }` dengan kode huruf kapital (khusus `OUT_OF_STOCK` pada `POST /api/orders` menyertakan daftar stok tersedia).

| Kode Error | HTTP Status | Kondisi |
|---|---|---|
| `VALIDATION` | `400` | Payload JSON tidak lolos validasi Zod atau field wajib tidak lengkap |
| `PRODUCT_UNAVAILABLE` | `400` | Produk tidak ditemukan atau `isActive === false` saat checkout (`POST /api/orders`) |
| `INVALID_CONTENT_TYPE` | `400` | `contentType` upload bukan `image/jpeg`, `image/png`, atau `image/webp` (`POST /api/admin/uploads/presign`) |
| `UNAUTHORIZED` | `401` | Cookie sesi admin/member tidak ada atau token HMAC tidak valid |
| `WRONG_PASSWORD` | `401` | Password admin salah saat `POST /api/admin/login` |
| `WRONG_CREDENTIALS` | `401` | Email atau password member salah saat `POST /api/auth/login` |
| `NOT_FOUND` | `404` | Produk atau order dengan id/kode terkait tidak ditemukan |
| `OUT_OF_STOCK` | `409` | Stok tidak cukup saat `POST /api/orders` (body: `{ error: "OUT_OF_STOCK", items: [{ productId, available }] }`) atau saat `POST /api/admin/orders/:id/approve` |
| `INVALID_STATE` | `409` | Order tidak berstatus `pending` saat `approve` atau `cancel` |
| `EMAIL_TAKEN` | `409` | Email sudah terdaftar saat `POST /api/auth/register` |
| `INTERNAL` | `500` | Kegagalan internal setelah percobaan ulang (mis. insert kode order gagal 3 kali) |

---

## 6. Pemecahan Masalah Umum

- **`ER_ACCESS_DENIED` atau koneksi ditolak ke port `3308` / `3306`**
  Pastikan container Docker sudah berjalan dan sehat:
  ```bash
  docker compose up -d mysql mysql-test
  docker compose ps
  ```
- **Error migrasi tidak ditemukan (`Can't find meta/_journal.json` di `./drizzle`)**
  `runMigrations()` di `apps/api/src/db/migrate.ts` membaca folder `./drizzle` relatif terhadap working directory. Selalu jalankan test dari `apps/api`:
  ```bash
  cd apps/api && bun test
  ```
- **Port `3308` (atau `3306` / `5173` / `8787`) bentrok**
  Periksa proses atau container lain yang memakai port tersebut. Jika ada MySQL lokal di host, hentikan sementara atau ubah mapping port host sebelum menjalankan container `mysql-test`.
- **Test flaky karena sisa data (`db.test.ts` gagal jumlah produk/order)**
  File test dijalankan berurutan pada satu database `maranatha_test`. Pastikan test yang menambah/mengubah data memanggil `resetToSeed()` sebelum/sesudah pengujian agar database kembali ke kondisi seed awal (8 produk aktif dan 1 member demo).
- **Playwright gagal klik atau form submit me-reload halaman (`/?`)**
  Terjadi jika interaksi dilakukan sebelum hidrasi SvelteKit di client selesai. Gunakan helper `waitForHydration(page)` setelah `page.goto(...)` sebelum menekan tombol atau submit form.
