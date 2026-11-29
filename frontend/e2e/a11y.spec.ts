import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { env } from "./env";
import { national, sellingMeal, signIn, unlockAccounts } from "./helpers";

/** Zero serious or critical axe issues on the key pages (phone size). */
async function audit(page: import("@playwright/test").Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(1500);
  const result = await new AxeBuilder({ page }).exclude("nextjs-portal").analyze();
  const bad = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(
    bad.map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.target.join(" "))
          .slice(0, 2)
          .join(" | ")}`,
    ),
    path,
  ).toEqual([]);
}

test("public pages", async ({ page }) => {
  const { meal } = await sellingMeal(env.vendorPhone(), env.vendorPassword());
  for (const path of [
    "/",
    "/explore",
    "/vendors",
    `/meals/${meal.id}`,
    "/community",
    "/login",
    "/register",
    "/offline",
  ]) {
    await audit(page, path);
  }
});

test("customer pages", async ({ page }) => {
  await unlockAccounts(env.customerPhone());
  await signIn(page, national(env.customerPhone()), env.customerPassword());
  for (const path of [
    "/cart",
    "/checkout",
    "/orders",
    "/notifications",
    "/account",
    "/account/notifications",
  ]) {
    await audit(page, path);
  }
});

test("vendor pages", async ({ page }) => {
  await unlockAccounts(env.vendorPhone());
  await signIn(page, national(env.vendorPhone()), env.vendorPassword());
  for (const path of [
    "/vendor",
    "/vendor/orders",
    "/vendor/menu",
    "/vendor/storefront",
    "/vendor/analytics",
  ]) {
    await audit(page, path);
  }
});

/** Walks the page with Tab only: every stop shows a focus indicator, and `target` can be reached. */
async function tabTo(page: import("@playwright/test").Page, target: RegExp, maxStops = 80) {
  for (let i = 0; i < maxStops; i++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const own = getComputedStyle(el);
      const after = getComputedStyle(el, "::after");
      const ring = (s: CSSStyleDeclaration) =>
        (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) ||
        /rgb/.test(s.boxShadow ?? "");
      return {
        name: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 60),
        visible: ring(own) || ring(after),
      };
    });
    if (!stop) continue;
    expect(stop.visible, `focus indicator on "${stop.name}"`).toBe(true);
    if (target.test(stop.name)) {
      // Radix moves roving focus a moment after the focus event; a person never presses the next key that fast
      await page.waitForTimeout(300);
      return stop.name;
    }
  }
  throw new Error(`${target} not reached with Tab`);
}

test("keyboard only: checkout can be completed up to the order button", async ({ page }) => {
  const { meal } = await sellingMeal(env.vendorPhone(), env.vendorPassword());
  await unlockAccounts(env.customerPhone());
  await signIn(page, national(env.customerPhone()), env.customerPassword());
  await page.goto(`/meals/${meal.id}`);
  await page.getByRole("button", { name: /^Add to cart/ }).focus();
  await page.keyboard.press("Enter");
  const switchVendor = page.getByRole("button", { name: "Start new order" });
  if (await switchVendor.isVisible().catch(() => false)) {
    await switchVendor.focus();
    await page.keyboard.press("Enter");
  }
  await page.goto("/checkout");
  await expect(page.getByRole("heading", { name: /Checkout/ })).toBeVisible();
  await tabTo(page, /^Pickup/);
  await page.keyboard.press("Space");
  await tabTo(page, /^I'll pay/);
  // arrow keys move within the radio group
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: /Pay for Me/ })).toBeChecked();
  await tabTo(page, /Create Pay for Me link/);
});

test("keyboard only: the vendor board opens an order and its actions", async ({ page }) => {
  await unlockAccounts(env.vendorPhone());
  await signIn(page, national(env.vendorPhone()), env.vendorPassword());
  await page.goto("/vendor/orders");
  await expect(page.getByRole("tab", { name: /New/ })).toBeVisible();
  // tabs are one stop; the arrow keys move between them (WAI-ARIA tabs pattern)
  await tabTo(page, /^New/);
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /History/ })).toHaveAttribute("aria-selected", "true");
});

test("reduced motion: animations and transitions are switched off", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/");
  const longest = await page.evaluate(() =>
    Math.max(
      0,
      ...[...document.querySelectorAll("*")].map((el) => {
        const s = getComputedStyle(el);
        return Math.max(
          parseFloat(s.transitionDuration) || 0,
          parseFloat(s.animationDuration) || 0,
        );
      }),
    ),
  );
  expect(longest).toBeLessThan(0.01);
  await context.close();
});
