import { expect, test } from "@playwright/test";

const ROUTES = [
  "/",
  "/revenue",
  "/customers",
  "/products",
  "/sellers",
  "/logistics",
  "/payments",
  "/experience",
  "/geography",
  "/governance",
  "/predictive",
  "/decision",
  "/explorer",
  "/methodology",
];

test.describe("AUREVIA Production Verification", () => {
  test("verifies KPIs, theme toggle, Web Worker cross-filtering, DuckDB-Wasm SQL, and all 14 routes", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`PAGEERROR: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`CONSOLE: ${msg.text()}`);
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByText("Marketplace Strategic Overview")).toBeVisible();
    await expect(page.getByRole("button", { name: /Merchandise Value \(GMV\): R\$ 13\.59M/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Total Orders: 99,441/i })).toBeVisible();

    // Measure initial load & transfer metrics
    const perf = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
      const totalTransferred = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);
      return {
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : 0,
        loadMs: nav ? Math.round(nav.loadEventEnd) : 0,
        transferredBytes: totalTransferred,
      };
    });
    console.log("PERF_INITIAL:", JSON.stringify(perf));

    // Drilldown drawer check
    await page.getByRole("button", { name: /Total Orders: 99,441/i }).click();
    await expect(page.getByText("Order Volume by Status")).toBeVisible();
    await page.getByRole("button", { name: "Close drilldown drawer" }).click();

    // Theme toggle check
    await page.getByRole("button", { name: /Toggle color theme/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "pearl");
    await page.getByRole("button", { name: /Toggle color theme/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "obsidian");

    // Global filter + Web Worker live recomputation + URL parameter check
    await page.getByRole("button", { name: /Filters/i }).click();
    await page.getByRole("button", { name: "SP", exact: true }).click();
    await page.getByRole("button", { name: /Apply & Return/i }).click();
    await expect(page.getByText(/State: SP/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Total Orders: 41,746/i })).toBeVisible({ timeout: 10_000 });
    await expect(page).toHaveURL(/states=SP/);

    // Reset filters
    await page.getByRole("button", { name: /Reset/i }).click();
    await expect(page).not.toHaveURL(/states=SP/);
    await expect(page.getByRole("button", { name: /Total Orders: 99,441/i })).toBeVisible({ timeout: 5_000 });

    // Visit every route & verify SPA refresh resilience
    for (const r of ROUTES.slice(1)) {
      await page.goto(r, { waitUntil: "domcontentloaded" });
      await expect(page.locator("main h1")).toBeVisible({ timeout: 20_000 });
    }

    // Verify DuckDB-Wasm SQL Playground executes real Parquet query on /explorer
    await page.goto("/explorer", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Star Schema Parquet Explorer")).toBeVisible();
    await page.getByRole("button", { name: /Run Query/i }).click();
    await expect(page.getByText(/Returned 8 rows/i)).toBeVisible({ timeout: 25_000 });

    // Verify Geographic 2D fallback renders cleanly when selected
    await page.goto("/geography", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Geographic Intelligence — Brazil 3D & 2D Explorer")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /2D Fallback/i }).click();
    await expect(page.getByText(/Brazil 2D Choropleth/i)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("mobile responsive layout & reduced motion support", async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    const page = await ctx.newPage();
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByText("Marketplace Strategic Overview")).toBeVisible();
    await page.getByRole("button", { name: /Open navigation menu/i }).click();
    await expect(page.getByRole("link", { name: "Revenue" })).toBeVisible();
    await ctx.close();
  });
});
