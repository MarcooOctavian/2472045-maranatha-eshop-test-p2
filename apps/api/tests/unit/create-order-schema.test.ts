import { describe, expect, test } from "bun:test";
import { createOrderSchema } from "shared";

const validPayload = {
  customerName: "Budi Santoso",
  customerEmail: "budi@example.com",
  customerPhone: "081234567890",
  shippingAddress: "Jl. Surya Sumantri No. 65, Bandung",
  items: [{ productId: 1, qty: 2 }],
};

describe("createOrderSchema", () => {
  test("menerima input order yang valid", () => {
    const result = createOrderSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
  });

  test("membuang (strip) field tambahan seperti price atau total", () => {
    const result = createOrderSchema.parse({
      ...validPayload,
      total: 100,
      shippingFee: 0,
      items: [{ productId: 1, qty: 2, unitPrice: 1 }],
    });

    expect("total" in result).toBe(false);
    expect("shippingFee" in result).toBe(false);
    expect("unitPrice" in result.items[0]!).toBe(false);
  });

  test("menolak email tidak valid", () => {
    const result = createOrderSchema.safeParse({
      ...validPayload,
      customerEmail: "bukan-email",
    });
    expect(result.success).toBe(false);
  });

  test("menolak customerName kosong", () => {
    const result = createOrderSchema.safeParse({
      ...validPayload,
      customerName: "",
    });
    expect(result.success).toBe(false);
  });

  test("menolak customerPhone terlalu pendek (< 6 karakter)", () => {
    const result = createOrderSchema.safeParse({
      ...validPayload,
      customerPhone: "12345",
    });
    expect(result.success).toBe(false);
  });

  test("menolak shippingAddress terlalu pendek (< 10 karakter)", () => {
    const result = createOrderSchema.safeParse({
      ...validPayload,
      shippingAddress: "Bandung",
    });
    expect(result.success).toBe(false);
  });

  test("menolak array items yang kosong", () => {
    const result = createOrderSchema.safeParse({
      ...validPayload,
      items: [],
    });
    expect(result.success).toBe(false);
  });

  test("menolak qty di luar rentang 1-99 atau bukan bilangan bulat", () => {
    expect(
      createOrderSchema.safeParse({ ...validPayload, items: [{ productId: 1, qty: 0 }] }).success
    ).toBe(false);
    expect(
      createOrderSchema.safeParse({ ...validPayload, items: [{ productId: 1, qty: 100 }] }).success
    ).toBe(false);
    expect(
      createOrderSchema.safeParse({ ...validPayload, items: [{ productId: 1, qty: 1.5 }] }).success
    ).toBe(false);
  });

  test("menolak productId <= 0 atau bukan bilangan bulat", () => {
    expect(
      createOrderSchema.safeParse({ ...validPayload, items: [{ productId: 0, qty: 1 }] }).success
    ).toBe(false);
    expect(
      createOrderSchema.safeParse({ ...validPayload, items: [{ productId: -5, qty: 1 }] }).success
    ).toBe(false);
  });
});