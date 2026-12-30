import { expect, test } from "@playwright/test";
import { env } from "./env";
import {
  ageAccount,
  apiCall,
  apiLogin,
  confirmPaymentStandIn,
  freshPhone,
  handoverCodeFor,
  national,
  otpFor,
  sellingMeal,
  signIn,
  unlockAccounts,
} from "./helpers";

type Order = { id: string; code: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await unlockAccounts(
    env.customerPhone(),
    env.vendorPhone(),
    env.adminEmail(),
    env.supportEmail(),
  );
});

/** Smoke 1: register → verify → browse → add → checkout delivery → payment → order paid. */
test("1. new customer orders a delivery and the order is paid", async ({ page }) => {
  const phone = freshPhone();
  const { meal } = await sellingMeal(env.vendorPhone(), env.vendorPassword());

  await page.goto("/register");
  await page.getByLabel("First name").fill("Efua");
  await page.getByLabel("Last name").fill("Tester");
  await page.getByLabel("Phone number").fill(national(phone));
  await page.getByLabel("Password", { exact: true }).fill("E2eTest#2026");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/verify/);
  const code = await otpFor(phone);
  await page
    .getByLabel(/Digit 1/)
    .first()
    .click();
  await page.keyboard.type(code);
  await expect(page).toHaveURL(/\/(explore)?(\?.*)?$/, { timeout: 30_000 });

  await page.goto(`/meals/${meal.id}`);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await page.goto("/checkout");
  await page.getByRole("radio", { name: /Delivery/ }).click();
  await page.getByRole("combobox", { name: "Delivery area" }).click();
  await page.getByRole("option").first().click();
  await page.getByLabel("Area", { exact: true }).fill("Madina");
  await page.getByLabel("Landmark").fill("Zongo junction");

  if (env.paystack) {
    // Real Paystack test mode: the browser is sent to the hosted page; the return is checked by the payment test below.
    await page.getByRole("radio", { name: /I'll pay/ }).click();
    const pay = page.getByRole("button", { name: /^Pay GH₵/ }).last();
    await pay.click();
    await page.waitForURL(/paystack\.(com|co)/, { timeout: 60_000 });
    test
      .info()
      .annotations.push({ type: "paystack", description: "reached Paystack's hosted checkout" });
    return;
  }
  await page.getByRole("radio", { name: /Pay for Me/ }).click();
  await page.getByLabel("Your name on the link").fill("Efua");
  await page.getByRole("button", { name: "Create Pay for Me link" }).last().click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const id = page.url().match(/orders\/([0-9a-f-]{36})/)![1];
  const order: Order = {
    id,
    code: (
      await page
        .getByText(/^Order CL-/)
        .first()
        .innerText()
    )
      .replace("Order ", "")
      .trim(),
  };
  await expect(page.getByText(/Waiting for your payer/)).toBeVisible();

  await confirmPaymentStandIn(order.code, "A friend");
  await page.reload();
  await expect(page.getByText(/Your meal is covered!/).first()).toBeVisible();
  await expect(page.getByText(/Paid by A friend/).first()).toBeVisible();
});

/** Smoke 2: the vendor accepts, marks ready and completes with the customer's code; the customer sees Completed. */
test("2. vendor runs an order to completion with the customer's code", async ({
  page,
  browser,
}) => {
  const { meal } = await sellingMeal(env.vendorPhone(), env.vendorPassword());
  const customer = await apiLogin(env.customerPhone(), env.customerPassword());
  const created = await apiCall<{ order: Order }>(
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

  await signIn(page, national(env.vendorPhone()), env.vendorPassword());
  await page.goto("/vendor/orders");
  await expect(page.getByText(created.order.code).first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/vendor/orders/${created.order.id}`);
  for (const [button, next] of [
    ["Accept order", "Start preparing"],
    ["Start preparing", "Mark ready"],
    ["Mark ready", "Enter collection code"],
  ] as const) {
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByRole("button", { name: next })).toBeVisible();
    await page.waitForTimeout(500);
  }
  await page.getByRole("button", { name: "Enter collection code" }).click();
  await page
    .getByLabel(/Digit 1/)
    .first()
    .click();
  await page.keyboard.type(await handoverCodeFor(created.order.code));
  await expect(page.getByText("Completed").first()).toBeVisible();

  const customerPage = await (await browser.newContext()).newPage();
  await signIn(customerPage, national(env.customerPhone()), env.customerPassword());
  await customerPage.goto(`/orders/${created.order.id}`);
  await expect(customerPage.getByText(/Completed\. Enjoy your chop!/)).toBeVisible();
});

/** Smoke 3: a guest opens a Pay for Me link; once paid, the link says so. */
test("3. Pay for Me link paid by a guest", async ({ page }) => {
  const { meal } = await sellingMeal(env.vendorPhone(), env.vendorPassword());
  const customer = await apiLogin(env.customerPhone(), env.customerPassword());
  const created = await apiCall<{ order: Order; payForMe: { url: string } }>(
    "POST",
    "orders",
    {
      items: [{ mealId: meal.id, quantity: 1, extras: [] }],
      fulfilment: "PICKUP",
      deliveryZoneId: null,
      paymentMode: "PAY_FOR_ME",
      payForMe: { displayName: "Kojo", message: "Lunch please?" },
    },
    customer.accessToken,
  );
  const path = new URL(created.payForMe.url).pathname;

  await page.goto(path);
  await expect(page.getByText("Kojo").first()).toBeVisible();
  await expect(page.getByText(/Lunch please\?/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay GH₵/ })).toBeEnabled();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

  await confirmPaymentStandIn(created.order.code, "Ama");
  await page.reload();
  await expect(page.getByText(/already been paid for/)).toBeVisible();
});

/** Smoke 4: a guest funds a community request. */
test("4. community request funded by a guest", async ({ page }) => {
  const { meal } = await sellingMeal(env.vendorPhone(), env.vendorPassword());
  await ageAccount(env.customerPhone());
  const customer = await apiLogin(env.customerPhone(), env.customerPassword());
  // the backend allows a limited number of open requests per person: close earlier test requests first
  const mine = await apiCall<{ id: string; paymentMode: string; status: string }[]>(
    "GET",
    "orders?active=true&limit=50",
    undefined,
    customer.accessToken,
  );
  for (const o of mine.filter(
    (o) => o.paymentMode === "COMMUNITY" && o.status === "AWAITING_PAYMENT",
  )) {
    await apiCall("POST", `orders/${o.id}/cancel`, {}, customer.accessToken);
  }
  const created = await apiCall<{ order: Order; community: { id: string } }>(
    "POST",
    "orders",
    {
      items: [{ mealId: meal.id, quantity: 1, extras: [] }],
      fulfilment: "PICKUP",
      deliveryZoneId: null,
      paymentMode: "COMMUNITY",
      community: { displayName: null, story: "End-to-end test request." },
    },
    customer.accessToken,
  );

  await page.goto(`/community/${created.community.id}`);
  await expect(page.getByText(/End-to-end test request\./)).toBeVisible();
  await page.getByRole("button", { name: /^Pay for this meal/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  await confirmPaymentStandIn(created.order.code, "Anonymous");
  await page.reload();
  await expect(page.getByText(/covered|funded|paid for/i).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay for this meal/ })).toHaveCount(0);
});

/** Smoke 5: an administrator approves a vendor application. */
test("5. admin approves a vendor", async ({ page }) => {
  const phone = freshPhone();
  await apiCall("POST", "auth/register", {
    firstName: "Yaa",
    lastName: "Applicant",
    phone,
    password: "E2eTest#2026",
  });
  await apiCall("POST", "auth/verify-phone", { phone, code: await otpFor(phone) });
  const applicant = await apiLogin(phone, "E2eTest#2026");
  const name = `E2E Kitchen ${phone.slice(-4)}`;
  const vendor = await apiCall<{ id: string }>(
    "POST",
    "vendor/apply",
    {
      name,
      description: null,
      phone,
      email: null,
      region: "Greater Accra",
      town: "Accra",
      area: "Osu",
      landmark: null,
      pickupEnabled: true,
      deliveryEnabled: false,
      avgPrepMinutes: 20,
      ownerFullName: "Yaa Applicant",
      ghanaCardNumber: "GHA-123456789-0",
      businessRegistrationNumber: null,
    },
    applicant.accessToken,
  );

  await signIn(page, env.adminEmail(), env.adminPassword(), /\/(admin)?(\?.*)?$/);
  await page.goto("/admin/vendors?status=PENDING_REVIEW");
  await page.getByText(name).filter({ visible: true }).first().click();
  await expect(page.getByText("Location and service")).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).first().click();
  await page.getByRole("button", { name: "Approve" }).last().click();
  await expect(page.getByText("Vendor approved")).toBeVisible();
  await expect(page.getByRole("button", { name: "Suspend" })).toBeVisible();
  const after = await apiCall<{ status: string }>(
    "GET",
    "vendor",
    undefined,
    applicant.accessToken,
    vendor.id,
  );
  expect(after.status).toBe("VERIFIED");
});

/** Smoke 6: a SUPPORT administrator is refused what their role doesn't allow. */
test("6. SUPPORT admin sees the access state for settings, team and audit", async ({ page }) => {
  await signIn(page, env.supportEmail(), env.supportPassword(), /\/(admin)?(\?.*)?$/);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Open menu" }).click();
  const nav = page.getByRole("dialog").getByRole("navigation", { name: "Admin" });
  await expect(nav).toContainText("Vendors");
  await expect(nav).not.toContainText("Settings");
  await page.keyboard.press("Escape");
  for (const path of ["/admin/settings", "/admin/team", "/admin/audit"]) {
    await page.goto(path);
    await expect(page.getByText("You don't have access to this")).toBeVisible();
  }
});
