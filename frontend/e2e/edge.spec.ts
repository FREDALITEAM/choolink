import { expect, test, type Page } from "@playwright/test";
import { env } from "./env";
import {
  ageAccount,
  apiCall,
  apiLogin,
  confirmPaymentStandIn,
  national,
  sellingMeal,
  signIn,
  unlockAccounts,
} from "./helpers";

/** Edge cases from the product brief that earlier phases did not already exercise (see PROGRESS.md "Edge cases"). */
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await unlockAccounts(env.customerPhone(), env.vendorPhone(), env.adminEmail());
});

async function cartWithMeal(page: Page, mealId: string) {
  await page.goto(`/meals/${mealId}`);
  // a cart from an earlier test may belong to another vendor: confirm the switch when asked
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  const switchVendor = page.getByRole("button", { name: "Start new order" });
  if (await switchVendor.isVisible().catch(() => false)) await switchVendor.click();
}

test("vendor closes while the customer is in checkout: the quote says so and payment is blocked", async ({
  page,
}) => {
  const { meal, vendorId, vendorToken } = await sellingMeal(
    env.vendorPhone(),
    env.vendorPassword(),
  );
  await signIn(page, national(env.customerPhone()), env.customerPassword());
  await cartWithMeal(page, meal.id);
  await page.goto("/checkout");
  await page.getByRole("radio", { name: /Pickup/ }).click();
  await page.getByRole("radio", { name: /Pay for Me/ }).click();
  await expect(page.getByRole("button", { name: "Create Pay for Me link" }).last()).toBeEnabled();
  try {
    await apiCall(
      "PATCH",
      "vendor/availability",
      { manualStatus: "CLOSED" },
      vendorToken,
      vendorId,
    );
    await page.reload();
    await expect(page.getByText(/closed/i).first()).toBeVisible();
    // after the reload the payment choice is back to "I'll pay"; whichever action is shown must be blocked
    await expect(
      page
        .getByRole("button", { name: /^Pay GH₵|^Create Pay for Me link|^Post to community/ })
        .last(),
    ).toBeDisabled();
  } finally {
    await apiCall("PATCH", "vendor/availability", { manualStatus: "AUTO" }, vendorToken, vendorId);
  }
});

test("network loss while placing an order: an error with retry, and only one order", async ({
  page,
}) => {
  const { meal } = await sellingMeal(env.vendorPhone(), env.vendorPassword());
  const customer = await apiLogin(env.customerPhone(), env.customerPassword());
  const before = await apiCall<unknown[]>(
    "GET",
    "orders?active=true&limit=100",
    undefined,
    customer.accessToken,
  );
  await signIn(page, national(env.customerPhone()), env.customerPassword());
  await cartWithMeal(page, meal.id);
  await page.goto("/checkout");
  await page.getByRole("radio", { name: /Pickup/ }).click();
  await page.getByRole("radio", { name: /Pay for Me/ }).click();
  // the connection drops on the order request itself
  await page.route(
    "**/api/bff/orders",
    (route) =>
      route.request().method() === "POST" ? route.abort("internetdisconnected") : route.continue(),
    { times: 1 },
  );
  await page.getByRole("button", { name: "Create Pay for Me link" }).last().click();
  await expect(page.getByText(/connection|offline|reach/i).first()).toBeVisible();
  const afterFailure = await apiCall<unknown[]>(
    "GET",
    "orders?active=true&limit=100",
    undefined,
    customer.accessToken,
  );
  expect(afterFailure.length).toBe(before.length);
  await page.getByRole("button", { name: "Create Pay for Me link" }).last().click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const afterRetry = await apiCall<unknown[]>(
    "GET",
    "orders?active=true&limit=100",
    undefined,
    customer.accessToken,
  );
  expect(afterRetry.length).toBe(before.length + 1);
});

test("session expires during checkout: the cart is kept and sign-in returns to checkout", async ({
  page,
  context,
}) => {
  const { meal } = await sellingMeal(env.vendorPhone(), env.vendorPassword());
  await signIn(page, national(env.customerPhone()), env.customerPassword());
  await cartWithMeal(page, meal.id);
  await page.goto("/checkout");
  await expect(page.getByText(meal.name).first()).toBeVisible();
  await context.clearCookies(); // both session cookies gone, as after expiry everywhere
  await page.reload();
  await expect(page).toHaveURL(/\/login\?next=%2Fcheckout/);
  await page.getByLabel("Phone number or email").fill(national(env.customerPhone()));
  await page.getByLabel("Password", { exact: true }).fill(env.customerPassword());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/checkout/);
  await expect(page.getByText(meal.name).first()).toBeVisible();
});

test("suspended vendor: new orders cannot be accepted, paid orders can be finished", async ({
  page,
}) => {
  const { meal, vendorId } = await sellingMeal(env.vendorPhone(), env.vendorPassword());
  const customer = await apiLogin(env.customerPhone(), env.customerPassword());
  const admin = await apiLogin(env.adminEmail(), env.adminPassword());
  const order = async () => {
    const created = await apiCall<{ order: { id: string; code: string } }>(
      "POST",
      "orders",
      {
        items: [{ mealId: meal.id, quantity: 1, extras: [] }],
        fulfilment: "PICKUP",
        deliveryZoneId: null,
        paymentMode: "PAY_FOR_ME",
        payForMe: { displayName: "E2E", message: null },
      },
      customer.accessToken,
    );
    await confirmPaymentStandIn(created.order.code);
    return created.order;
  };
  const accepted = await order();
  const vendor = await apiLogin(env.vendorPhone(), env.vendorPassword());
  await apiCall("POST", `vendor/orders/${accepted.id}/accept`, {}, vendor.accessToken, vendorId);
  const waiting = await order();
  await apiCall(
    "POST",
    `admin/vendors/${vendorId}/suspend`,
    { note: "End-to-end test of a suspension." },
    admin.accessToken,
  );
  try {
    await signIn(page, national(env.vendorPhone()), env.vendorPassword());
    await page.goto(`/vendor/orders/${waiting.id}`);
    await expect(page.getByText(/suspended, so new orders can't be accepted/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Accept order" })).toBeDisabled();
    await page.goto(`/vendor/orders/${accepted.id}`);
    await page.getByRole("button", { name: "Start preparing" }).click();
    await expect(page.getByRole("button", { name: "Mark ready" })).toBeVisible();
    await page.goto(`/vendor/orders/${waiting.id}`);
    await page.getByRole("button", { name: "Reject" }).click();
    await page.getByRole("button", { name: "We're too busy right now" }).click();
    await page.getByRole("button", { name: "Reject and refund" }).click();
    await expect(page.getByText(/The customer is refunded in full/)).toBeVisible({
      timeout: 40_000,
    });
  } finally {
    await apiCall("POST", `admin/vendors/${vendorId}/reactivate`, {}, admin.accessToken);
  }
});

test("admin removes a community request with an unpaid order: the order is cancelled", async ({
  page,
  browser,
}) => {
  const { meal } = await sellingMeal(env.vendorPhone(), env.vendorPassword());
  await ageAccount(env.customerPhone());
  const customer = await apiLogin(env.customerPhone(), env.customerPassword());
  const mine = await apiCall<{ id: string; paymentMode: string; status: string }[]>(
    "GET",
    "orders?active=true&limit=100",
    undefined,
    customer.accessToken,
  );
  for (const o of mine.filter(
    (o) => o.paymentMode === "COMMUNITY" && o.status === "AWAITING_PAYMENT",
  )) {
    await apiCall("POST", `orders/${o.id}/cancel`, {}, customer.accessToken);
  }
  const created = await apiCall<{ order: { id: string }; community: { id: string } }>(
    "POST",
    "orders",
    {
      items: [{ mealId: meal.id, quantity: 1, extras: [] }],
      fulfilment: "PICKUP",
      deliveryZoneId: null,
      paymentMode: "COMMUNITY",
      community: { displayName: null, story: "Request to be removed by the moderation test." },
    },
    customer.accessToken,
  );

  await signIn(page, env.adminEmail(), env.adminPassword(), /\/(admin)?(\?.*)?$/);
  await page.goto(`/admin/community/${created.community.id}`);
  await page.getByRole("button", { name: "Remove" }).first().click();
  await page.getByLabel(/Note/).fill("Removed by the end-to-end test.");
  await page.getByRole("button", { name: "Remove" }).last().click();
  await expect(page.getByText("Removed", { exact: true }).first()).toBeVisible();

  await expect
    .poll(
      async () =>
        (
          await apiCall<{ status: string }>(
            "GET",
            `orders/${created.order.id}`,
            undefined,
            customer.accessToken,
          )
        ).status,
    )
    .toBe("CANCELLED");
  const viewer = await (await browser.newContext()).newPage();
  await viewer.goto(`/community/${created.community.id}`);
  await expect(viewer.getByText(/couldn't find|can't find|no longer/i).first()).toBeVisible();
});
