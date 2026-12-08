import { describe, expect, test } from "bun:test";
import { createS3Presigner } from "../../src/lib/s3";
import type { Env } from "../../src/env";

const mockEnv: Env = {
  adminPassword: "pass",
  adminSessionSecret: "secret",
  shippingFlatFee: 15000,
  bankName: "BCA",
  bankAccountNumber: "1234567890",
  bankAccountHolder: "Maranatha",
  s3Bucket: "test-bucket",
  s3Region: "us-east-1",
  s3Endpoint: "http://localhost:9000",
  s3PublicBaseUrl: "http://localhost:9000/test-bucket",
  awsAccessKeyId: "minioadmin",
  awsSecretAccessKey: "minioadmin",
};

describe("createS3Presigner", () => {
  const presigner = createS3Presigner(mockEnv);

  test("menolak content type di luar whitelist dengan INVALID_CONTENT_TYPE", async () => {
    await expect(
      presigner.createPresignedUpload({
        filename: "doc.pdf",
        contentType: "application/pdf",
      })
    ).rejects.toThrow("INVALID_CONTENT_TYPE");
  });

  test("mengembalikan uploadUrl, fields, dan publicUrl untuk tipe gambar valid", async () => {
    for (const contentType of ["image/jpeg", "image/png", "image/webp"]) {
      const res = await presigner.createPresignedUpload({
        filename: "foto.png",
        contentType,
      });

      expect(res.uploadUrl).toContain("http://localhost:9000/test-bucket");
      expect(res.fields["Content-Type"]).toBe(contentType);
      expect(res.fields.key).toMatch(/^products\/[0-9a-f-]+-foto\.png$/);
      expect(res.publicUrl).toBe(`${mockEnv.s3PublicBaseUrl}/${res.fields.key}`);
    }
  });

  test("tetap bekerja tanpa s3Endpoint (mode AWS S3 standar)", async () => {
    const awsPresigner = createS3Presigner({ ...mockEnv, s3Endpoint: undefined });
    const res = await awsPresigner.createPresignedUpload({
      filename: "kaos.jpg",
      contentType: "image/jpeg",
    });

    expect(res.uploadUrl).toContain("test-bucket");
    expect(res.publicUrl).toMatch(/^http:\/\/localhost:9000\/test-bucket\/products\/.*-kaos\.jpg$/);
  });
});