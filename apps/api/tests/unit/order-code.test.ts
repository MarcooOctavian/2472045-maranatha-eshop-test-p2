import { describe, expect, test } from "bun:test";
import { generateOrderCode } from "../../src/lib/order-code";

describe("generateOrderCode", () => {
  test("mengembalikan format ORD- diikuti 8 karakter", () => {
    const code = generateOrderCode();
    expect(code).toMatch(/^ORD-[A-Z2-9]{8}$/);
    expect(code.length).toBe(12);
  });

  test("tidak mengandung karakter ambigu (I, O, 0, 1)", () => {
    for (let i = 0; i < 100; i++) {
      const suffix = generateOrderCode().slice(4);
      expect(suffix).not.toMatch(/[IO01]/);
    }
  });

  test("menghasilkan kode yang unik di setiap pemanggilan", () => {
    const codes = new Set(Array.from({ length: 100 }, () => generateOrderCode()));
    expect(codes.size).toBe(100);
  });
});