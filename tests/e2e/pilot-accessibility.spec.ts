import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.describe("Phase 7 pilot accessibility & keyboard navigation", () => {
  test("landing page (/) passes axe-core WCAG 2.2 AA scan and supports keyboard Tab navigation", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.keyboard.press("Tab");
    const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? "");
    expect(["A", "BUTTON", "INPUT"]).toContain(activeTag);

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });

  test("login page (/login) passes axe-core WCAG 2.2 AA scan and has accessible form controls", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });

  test("campus home (/home) handles auth gate cleanly and passes WCAG 2.2 AA scan when authenticated", async ({
    page,
    context,
  }) => {
    const cookieHeader = process.env.CAMPUSLY_E2E_SESSION_COOKIE;
    if (cookieHeader) {
      const baseUrl = process.env.CAMPUSLY_BASE_URL || "http://127.0.0.1:3000";
      const parsedCookies = cookieHeader
        .split(";")
        .map((pair) => pair.trim())
        .filter(Boolean)
        .map((pair) => {
          const idx = pair.indexOf("=");
          return {
            name: pair.slice(0, idx),
            value: pair.slice(idx + 1),
            url: baseUrl,
          };
        });
      await context.addCookies(parsedCookies);
    }

    const response = await page.goto("/home");
    expect(response?.status() ?? 500).toBeLessThan(500);

    if (page.url().includes("/home")) {
      await expect(page.locator('a[href="#main-content"]')).toBeAttached();
      await expect(page.locator("main#main-content")).toBeVisible();
    }

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });
});
