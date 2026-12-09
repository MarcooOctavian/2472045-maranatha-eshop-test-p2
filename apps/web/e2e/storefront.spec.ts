import { test, expect, type Page } from "@playwright/test";

async function waitForHydration(page: Page) {
  await expect(
    page
      .locator("header")
      .getByRole("link", { name: "Login" })
      .or(page.locator("header").getByRole("button", { name: "Logout" }))
  ).toBeVisible();
}

async function addFirstProductToCart(page: Page, qty = 1) {
  await page.goto("/products");
  await waitForHydration(page);
  await page.locator('main a[href^="/products/"]').first().click();
  await expect(page).toHaveURL(/\/products\/\d+/);
  await waitForHydration(page);
  if (qty !== 1) {
    await page.locator("#qty").fill(String(qty));
  }
  await page.getByRole("button", { name: "Tambah ke Cart" }).click();
}

async function createOrderViaCheckout(page: Page) {
  await addFirstProductToCart(page, 1);
  await page.goto("/cart");
  await waitForHydration(page);
  await page.getByRole("link", { name: "Lanjut ke Checkout" }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await waitForHydration(page);

  await page.locator("#name").fill("Budi Playwright");
  await page.locator("#email").fill("budi.pw@example.com");
  await page.locator("#phone").fill("081234567890");
  await page.locator("#address").fill("Jl. Melati No. 10, Bandung, Jawa Barat");
  await page.getByRole("button", { name: "Buat Pesanan" }).click();

  await expect(page).toHaveURL(/\/order\/ORD-[A-Z0-9]+/);
  const url = page.url();
  const code = url.split("/order/")[1]!;
  return { url, code };
}

test.describe("Maranatha E2E", () => {
  test("home & halaman produk menampilkan kartu produk (SSR)", async ({ page }) => {
    await page.goto("/");
    const homeCards = page.locator('main a[href^="/products/"]');
    await expect(homeCards.first()).toBeVisible();
    await expect(page.getByText("Kaos Katun Maranatha")).toBeVisible();

    await page.goto("/products");
    await expect(page.getByRole("heading", { name: "Produk" })).toBeVisible();
    const productCards = page.locator('main a[href^="/products/"]');
    expect(await productCards.count()).toBeGreaterThanOrEqual(8);
  });

  test("tambah ke cart -> badge bertambah -> qty tersimpan setelah reload", async ({ page }) => {
    await addFirstProductToCart(page, 2);

    const badge = page.getByTestId("cart-badge");
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText("2");

    await page.reload();
    await expect(page.getByTestId("cart-badge")).toHaveText("2");

    await page.goto("/cart");
    await expect(page.locator('input[type="number"]').first()).toHaveValue("2");
  });

  test("checkout order -> redirect ke /order/:code -> status pending + instruksi transfer", async ({ page }) => {
    const { code } = await createOrderViaCheckout(page);

    await expect(page.getByRole("heading", { name: `Pesanan ${code}` })).toBeVisible();
    await expect(page.getByText("Menunggu Pembayaran")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Instruksi Pembayaran" })).toBeVisible();
    await expect(page.getByText(/BCA — 1234567890/)).toBeVisible();
  });

  test("login admin -> approve order -> halaman order menampilkan paid", async ({ page }) => {
    const { url, code } = await createOrderViaCheckout(page);

    await page.goto("/admin");
    await waitForHydration(page);
    await page.locator("#password").fill(process.env.ADMIN_PASSWORD ?? "admin123");
    await page.getByRole("button", { name: "Masuk" }).click();

    const orderCard = page.locator("div.p-4", { hasText: code });
    await expect(orderCard).toBeVisible();
    await orderCard.getByRole("button", { name: "Approve" }).click();
    await expect(orderCard).toBeHidden();

    await page.goto(url);
    await expect(page.getByText("Sudah Dibayar")).toBeVisible();
    await expect(page.getByText(/Pembayaran diterima/)).toBeVisible();
  });

  test("register member -> login -> logout", async ({ page }) => {
    const email = `pw-${Date.now()}@example.com`;
    const password = "secret123";

    await page.goto("/register");
    await waitForHydration(page);
    await page.locator("#name").fill("User Playwright");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Daftar" }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("header").getByText("User Playwright")).toBeVisible();
    await page.getByRole("button", { name: "Logout" }).click();
    await expect(page.locator("header").getByRole("link", { name: "Login" })).toBeVisible();

    await page.goto("/login");
    await waitForHydration(page);
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Login" }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("header").getByText("User Playwright")).toBeVisible();
    await page.getByRole("button", { name: "Logout" }).click();
    await expect(page.locator("header").getByRole("link", { name: "Login" })).toBeVisible();
  });
});
