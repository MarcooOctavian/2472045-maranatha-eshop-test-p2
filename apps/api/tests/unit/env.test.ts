import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { envFromProcess } from "../../src/env";

const VALID_ENV = {
  ADMIN_PASSWORD: "admin-pass",
  ADMIN_SESSION_SECRET: "session-secret",
  BANK_NAME: "BCA",
  BANK_ACCOUNT_NUMBER: "123456",
  BANK_ACCOUNT_HOLDER: "Maranatha",
  S3_BUCKET: "eshop-bucket",
  S3_PUBLIC_BASE_URL: "https://cdn.example.com",
  S3_ACCESS_KEY_ID: "key-id",
  S3_SECRET_ACCESS_KEY: "secret-key",
};

describe("envFromProcess", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    for (const key of [
      ...Object.keys(VALID_ENV),
      "SHIPPING_FLAT_FEE",
      "S3_REGION",
      "S3_ENDPOINT",
    ]) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  test("mem-parsing semua env wajib dengan nilai default untuk opsional", () => {
    Object.assign(process.env, VALID_ENV);

    const env = envFromProcess();
    expect(env.adminPassword).toBe("admin-pass");
    expect(env.adminSessionSecret).toBe("session-secret");
    expect(env.shippingFlatFee).toBe(0);
    expect(env.s3Region).toBe("us-east-1");
    expect(env.s3Endpoint).toBeUndefined();
    expect(env.s3Bucket).toBe("eshop-bucket");
  });

  test("mem-parsing nilai opsional jika diisi", () => {
    Object.assign(process.env, VALID_ENV, {
      SHIPPING_FLAT_FEE: "25000",
      S3_REGION: "ap-southeast-1",
      S3_ENDPOINT: "http://localhost:9000",
    });

    const env = envFromProcess();
    expect(env.shippingFlatFee).toBe(25000);
    expect(env.s3Region).toBe("ap-southeast-1");
    expect(env.s3Endpoint).toBe("http://localhost:9000");
  });

  test("melempar error jika salah satu env wajib kosong", () => {
    Object.assign(process.env, VALID_ENV);
    delete process.env.ADMIN_PASSWORD;

    expect(() => envFromProcess()).toThrow("env ADMIN_PASSWORD is required");
  });
});