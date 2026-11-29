import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { env } from "./env";

/* -------------------------------------------------------------- database */

async function withDb<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: env.databaseUrl() });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** The latest one-time code sent to a phone (the local backend uses the console SMS provider and keeps the outbox). */
export const otpFor = (phone: string) =>
  withDb(async (c) => {
    const r = await c.query(
      "select body from sms_messages where to_phone=$1 and kind='OTP' order by created_at desc limit 1",
      [phone],
    );
    const code = /\b(\d{6})\b/.exec(r.rows[0]?.body ?? "")?.[1];
    if (!code) throw new Error(`No code was sent to ${phone}`);
    return code;
  });

export const handoverCodeFor = (orderCode: string) =>
  withDb(
    async (c) =>
      (await c.query("select handover_code from orders where code=$1", [orderCode])).rows[0]
        .handover_code as string,
  );

/**
 * TEST STAND-IN for Paystack confirming a payment (charge.success). Paystack's hosted checkout cannot be driven by a
 * headless browser (bot check), and the local backend may not reach Paystack at all. This writes what the backend's
 * applyPaid() writes: a PAID payment row, the order moved to AWAITING_ACCEPTANCE with its acceptance deadline from the
 * orders.acceptance_minutes setting, the Pay for Me request or community request closed as paid. Local test data only.
 */
export const confirmPaymentStandIn = (orderCode: string, payerName = "E2E payer") =>
  withDb(async (c) => {
    const o = (await c.query("select * from orders where code=$1", [orderCode])).rows[0];
    const setting = (
      await c.query("select value from platform_settings where key='orders.acceptance_minutes'")
    ).rows[0];
    const minutes = setting ? Number(setting.value) : 10;
    const ref = `E2E-${randomBytes(6).toString("hex")}`;
    const kind = o.payment_mode === "SELF" ? "CUSTOMER" : o.payment_mode;
    await c.query(
      `insert into payments (reference, order_id, status, payer_kind, payer_email, payer_name, amount_pesewas, commission_pesewas,
         transaction_charge_pesewas, vendor_share_pesewas, subaccount_code, paid_at, channel)
       values ($1,$2,'PAID',$3,'e2e.payer@example.com',$4,$5,$6,$6,$7,'ACCT_e2e',now(),'test')`,
      [
        ref,
        o.id,
        kind,
        payerName,
        o.total_pesewas,
        o.commission_pesewas,
        o.total_pesewas - o.commission_pesewas,
      ],
    );
    await c.query(
      `update orders set status='AWAITING_ACCEPTANCE', payment_status='PAID', paid_at=now(),
         accept_by=now()+make_interval(mins => $2), payment_expires_at=null, row_version=row_version+1 where id=$1`,
      [o.id, minutes],
    );
    await c.query(
      "update payment_requests set status='PAID', paid_at=now(), payer_name=$2 where order_id=$1",
      [o.id, payerName],
    );
    const cr = (await c.query("select id from community_requests where order_id=$1", [o.id]))
      .rows[0];
    if (cr) {
      await c.query(
        "update community_requests set status='FUNDED', funded_pesewas=target_pesewas, funded_at=now() where id=$1",
        [cr.id],
      );
    }
    await c.query(
      "insert into order_events (order_id,event,actor,note) values ($1,'AWAITING_ACCEPTANCE','PAYER','Paid (test stand-in)')",
      [o.id],
    );
    return ref;
  });

/** A community request needs an account older than community.min_account_age_hours: age the test account. */
export const ageAccount = (phone: string) =>
  withDb((c) =>
    c.query("update users set created_at = now() - interval '3 days' where phone=$1", [phone]),
  );

export const unlockAccounts = (...identifiers: string[]) =>
  withDb((c) =>
    c.query(
      "update users set failed_login_count=0, locked_until=null where phone = any($1) or email = any($1)",
      [identifiers],
    ),
  );

/* ------------------------------------------------------------------- API */

export async function apiCall<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  vendorId?: string,
) {
  const res = await fetch(`${env.apiURL}/${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(vendorId ? { "X-Vendor-Id": vendorId } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as { success: boolean; data: T; message: string; key?: string };
  if (!json.success) throw new Error(`${method} ${path}: ${json.key} ${json.message}`);
  return json.data;
}

export const apiLogin = async (identifier: string, password: string) =>
  await apiCall<{ accessToken: string; user: { vendors: { id: string }[] } }>(
    "POST",
    "auth/login",
    { identifier, password },
  );

/** A fresh, valid Ghana mobile number for a test account: +23320 then 7 random digits. */
export const freshPhone = () => `+23320${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
export const national = (e164: string) => `0${e164.slice(4)}`;

/* -------------------------------------------------------------------- UI */

export async function signIn(
  page: Page,
  identifier: string,
  password: string,
  // people with a vendor workspace land in it after sign-in
  expectPath: RegExp = /\/(vendor)?(\?.*)?$/,
) {
  await page.goto("/login");
  await page.getByLabel("Phone number or email").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(expectPath);
}

/** The first meal the test vendor is selling right now. */
export async function sellingMeal(vendorPhone: string, password: string) {
  const { accessToken, user } = await apiLogin(vendorPhone, password);
  const vendorId = user.vendors[0].id;
  const meals = await apiCall<
    { id: string; name: string; isAvailable: boolean; isArchived: boolean }[]
  >("GET", "vendor/meals", undefined, accessToken, vendorId);
  const meal = meals.find((m) => m.isAvailable && !m.isArchived);
  if (!meal) throw new Error("The test vendor has no available meal");
  return { meal, vendorId, vendorToken: accessToken };
}
