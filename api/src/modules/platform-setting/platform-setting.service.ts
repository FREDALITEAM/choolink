import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { Errors } from "@/lib/errors/errors";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { env } from "@/config/env";
import { actorLabel, emailSuperAdmins } from "@/lib/email/superAdminAlert";

/** Settings with real impact on money, approvals or messaging: every super administrator is told (e-mail and in the app) who changed what. */
const MONEY_SETTING = /^(commission\.|payments\.|refunds\.|vendor_debt\.|expenses\.|finance\.|messages\.)/;

/**
 * Settings that decide WHO approves money or what the figures cover. One person must not be able to change them alone, so a change waits for
 * a second super administrator (see SettingChangeService). With only one super administrator there is nobody else, so it applies at once.
 */
const PROTECTED_SETTINGS: ReadonlySet<string> = new Set(["expenses.approval_mode", "expenses.min_approvals", "finance.tracking_from"]);
export const isProtectedSetting = (key: string) => PROTECTED_SETTINGS.has(key);

/**
 * Business rules the operator can change without a deployment. Every key has a default, so a fresh database works; a value is stored
 * only after someone changes it. Values are validated here and audited. Orders keep the values that applied when they were placed
 * (commission rate is copied onto each order), so changing a setting never rewrites history.
 */
type Def = { label?: string } & (
  | { kind: "int"; default: number; min: number; max: number; description: string; public?: boolean }
  /** A number with up to 2 decimals, typed as people say it: a percentage (10 = 10%) or an amount in cedis (2.50 = GH₵2.50). */
  | { kind: "percent" | "ghs"; default: number; min: number; max: number; description: string; public?: boolean }
  | { kind: "bool"; default: boolean; description: string; public?: boolean }
  /** One of a fixed list of values (stored as the `value`; `label` is what administrators see). */
  | { kind: "choice"; default: string; options: readonly { value: string; label: string }[]; description: string; public?: boolean }
  | { kind: "text"; default: string | null; max: number; description: string; public?: boolean; email?: boolean; phone?: boolean; date?: boolean }
);

export const SETTINGS = {
  "commission.rate_percent": { kind: "percent", default: 10, min: 0, max: 50, description: "ChooLink commission on the food subtotal, as a percentage (10 = 10%, 7.5 = 7.5%). Delivery fees go to the vendor in full. A vendor can have its own rate; changes apply to new orders only." },
  "commission.min_ghs": { kind: "ghs", default: 0, min: 0, max: 1000, description: "Smallest commission per order, in cedis (e.g. 1.50). Never more than the food subtotal. Use it to cover the Paystack fee on very small orders." },
  "payments.paystack_fee_payer": { kind: "choice", label: "Who pays the Paystack fee", default: "PLATFORM", options: [{ value: "PLATFORM", label: "Platform" }, { value: "CUSTOMER", label: "Customer" }],
    description: "Platform: payers pay exactly the order total and ChooLink bears Paystack's fee. Customer: a service fee (the percentage below, calculated on the order total) is added to what the payer is charged. The fee always goes to ChooLink, never to the vendor, and vendors are paid the same either way. Applies to payments started after the change; payments already open keep the amount they were opened with." },
  "payments.customer_fee_percent": { kind: "percent", label: "Customer fee (%)", default: 1.95, min: 0, max: 20, description: "Used only when the customer pays the Paystack fee: the percentage of the order total (food + delivery) added to what the payer is charged, e.g. 1.95 turns GH₵10.00 into GH₵10.20 (rounded to the pesewa). Set it to whatever you want customers to pay; it does not change what Paystack takes (currently 1.95%)." },
  "orders.acceptance_minutes": { kind: "int", default: 10, min: 2, max: 60, public: true, description: "Minutes a vendor has to accept a paid order. After that the order is rejected automatically and refunded." },
  "orders.unpaid_expiry_minutes": { kind: "int", default: 30, min: 10, max: 240, description: "Minutes an order paid by the customer themselves may wait for payment before it expires." },
  "orders.handover_max_attempts": { kind: "int", default: 3, min: 2, max: 5, description: "Wrong 2-digit collection codes (pickup orders) allowed before the handover is locked and needs an administrator. Keep it low: a 2-digit code can be guessed." },
  "orders.max_items": { kind: "int", default: 20, min: 1, max: 50, description: "Most lines one order may have." },
  "refunds.working_days": { kind: "int", default: 3, min: 1, max: 14, public: true, description: "Working days (Monday to Friday) the platform team promises to refund a payer in. Shown to payers when an order is rejected or cancelled after payment, and administrators are reminded about refunds close to or past this date." },
  "refunds.customer_fee_policy": { kind: "choice", label: "Refund of the customer's Paystack fee", default: "AUTO", options: [
      { value: "AUTO", label: "Automatic (recommended)" }, { value: "FULL", label: "Always refund everything" }, { value: "KEEP_PAYSTACK_COST", label: "Always keep Paystack's cost" }, { value: "KEEP_FEE", label: "Always keep the whole customer fee" }],
    description: "Paystack never returns its own fee on a refund, so someone bears it. Only for refunds of a whole payment; the food and delivery money always goes back in full. Automatic (fair: whoever caused it pays): the customer cancelled -> the customer loses what Paystack kept (never more than the fee they paid); the vendor caused it (rejected, cancelled, no answer in time) -> the vendor bears Paystack's cost, charged only if Paystack has not already taken it from their payout; an administrator's decision -> ChooLink bears it. Always refund everything: ChooLink bears it every time. Always keep Paystack's cost / the whole customer fee: the customer bears it every time (out of the fee they paid)" },
  "refunds.require_approval": { kind: "bool", default: true, description: "When on, every refund waits for a platform administrator to approve it before the money is sent back through Paystack. When off, refunds are sent automatically (administrators are still alerted)." },
  "notifications.vendor_new_order_sms": { kind: "bool", default: true, description: "Send vendors an SMS for every new paid order (in-app and push alerts are always sent). Switch off to stop new-order SMS for all vendors; vendors and administrators can also switch it off per store." },
  "vendor_debt.limit_ghs": { kind: "ghs", default: 100, min: 0, max: 10000, description: "A vendor's store stops taking new orders while it owes ChooLink at least this much after refunds (in cedis). 0 turns the limit off." },
  "vendor_debt.repay_days": { kind: "int", default: 7, min: 1, max: 60, description: "Days a vendor has to clear money owed after a refund. Still owing after that, the store stops taking new orders until it is repaid." },
  "vendor_debt.repay_instructions": { kind: "text", default: null, max: 300, description: "How vendors pay ChooLink back by hand, shown in their dashboard and reminders (e.g. 'Send to MTN MoMo 0240000000 (ChooLink Ltd), reference: your store name')." },
  "pay_for_me.expiry_minutes": { kind: "int", default: 60, min: 10, max: 1440, public: true, description: "How long a Pay for Me link can be paid." },
  "community.enabled": { kind: "bool", default: true, public: true, description: "Shows the community feed and lets customers post public meal requests." },
  "community.expiry_hours": { kind: "int", default: 24, min: 1, max: 72, public: true, description: "How long a public community request stays open." },
  "community.max_open_per_user": { kind: "int", default: 1, min: 1, max: 5, description: "Open public requests one person may have at a time." },
  "community.min_account_age_hours": { kind: "int", default: 24, min: 0, max: 720, description: "How old an account must be before it can post a public request (fraud protection)." },
  "community.report_hide_threshold": { kind: "int", default: 3, min: 1, max: 20, description: "Reports from different people that hide a request until an administrator reviews it." },
  "community.reservation_minutes": { kind: "int", default: 10, min: 5, max: 30, description: "While someone is on the payment page for a community request, others are asked to wait this long (prevents double funding)." },
  "marketplace.ranking": { kind: "choice", label: "Order of the public food list", default: "FAIR_MIX", options: [
      { value: "FAIR_MIX", label: "Fair mix (recommended)" }, { value: "POPULARITY", label: "Best sellers first" }],
    description: "How the default (\"Recommended\") food list is ordered. Fair mix: every active vendor gets a turn. The list is built in rounds, one meal per vendor per round (each vendor's best seller first), and the vendors' order is reshuffled every few hours, so no vendor can fill the first page. Meals you can order now always come before closed or sold-out ones. Best sellers first: the old order, by paid orders in the last 30 days, then newest. The Popular, Newest and price sorts are not affected." },
  "marketplace.rotation_hours": { kind: "int", default: 3, min: 1, max: 24, description: "Fair mix only: how often (in hours) the order of vendors is reshuffled. A visitor keeps the same order while it lasts, so paging through the list is stable." },
  "marketplace.new_vendor_days": { kind: "int", default: 14, min: 0, max: 60, description: "Fair mix only: a newly verified vendor tends to come earlier in each round for this many days (the lift fades day by day). 0 turns it off." },
  "messages.enabled": { kind: "bool", default: true, description: "Lets administrators with the messages permission send email, SMS and push messages to administrators, vendors and customers. Switch off to stop all new sends at once (messages already sending carry on; an administrator can cancel them)." },
  "messages.max_recipients": { kind: "int", default: 5000, min: 1, max: 100000, description: "Most people one message may go to. A safety rail against sending to far more people than intended; raise it when the audience genuinely grows." },
  "messages.sms_max_recipients": { kind: "int", default: 1000, min: 1, max: 100000, description: "Most people one message may be sent to BY SMS. SMS costs money for every message part, so this is lower than the general limit." },
  "expenses.approval_mode": { kind: "choice", label: "Who must approve an expense", default: "ALL", options: [{ value: "ALL", label: "Every other super administrator" }, { value: "MIN", label: "At least the number below" }], description: "How many super administrators must approve an expense before it counts. The person who recorded it never approves their own. A change to this waits for a second super administrator." },
  "expenses.min_approvals": { kind: "int", default: 2, min: 1, max: 20, description: "Used when approval mode is 'At least the number below'. Never more than the super administrators available. A change to this waits for a second super administrator." },
  "expenses.expiry_days": { kind: "int", default: 14, min: 1, max: 90, description: "An expense nobody decided in this many days expires (it never counts). Super administrators who have not voted get a reminder first." },
  "expenses.receipt_required_above_ghs": { kind: "ghs", default: 200, min: 0, max: 1000000, description: "An expense above this amount (in cedis) must have a receipt photo. 0 = always required." },
  "finance.safety_threshold_ghs": { kind: "ghs", default: 0, min: 0, max: 100000000, description: "The remaining revenue turns amber below this amount (red below zero)." },
  "finance.tracking_from": { kind: "text", default: null, max: 10, date: true, description: "The first day the revenue and expense figures cover (YYYY-MM-DD). Earlier sales are left out of 'remaining revenue' and expenses cannot be dated before it. Empty = since the first paid order. A change to this waits for a second super administrator." },
  "messages.allow_promotional_sms": { kind: "bool", default: false, description: "Allows promotional (offers, marketing) messages by SMS. Off by default: people have no way to opt out of an SMS, so only service messages (account, policy and platform notices) may go by SMS. Email and push can always carry promotions (people can opt out of those)." },
  "reviews.enabled": { kind: "bool", default: true, public: true, description: "Customer ratings and reviews. When on, a customer can rate an order once it is completed, ratings show on vendor cards and stores, and vendors see their reviews. When off, no new reviews are accepted and no ratings are shown anywhere (nothing is deleted; turning it on again brings everything back)." },
  "reviews.window_days": { kind: "int", default: 14, min: 1, max: 90, description: "How many days after an order is completed the customer can still leave a review." },
  "reviews.edit_hours": { kind: "int", default: 24, min: 0, max: 168, description: "How many hours after posting a customer can still change their own review (rating and comment). 0 = reviews cannot be edited. A review the vendor has replied to can no longer be edited." },
  "reviews.min_to_show": { kind: "int", default: 3, min: 1, max: 50, description: "A vendor's star average is shown to the public only after this many visible reviews, so one early review does not define a new store. The reviews themselves are listed from the first one." },
  "reviews.vendor_replies": { kind: "bool", default: true, description: "Let a vendor's owner write one public reply under each review." },
  "marketplace.rating_lift": { kind: "int", default: 0, min: 0, max: 100, description: "Fair mix only: how much a vendor's rating moves it inside each round of the food list. 0 = ratings do not affect the order (default). 100 = a 5-star store comes much earlier and a 1-star store much later. Only vendors with enough reviews (see reviews.min_to_show) are moved, and every vendor still appears in every round." },
  "vendors.reliability_alerts": { kind: "bool", default: true, description: "Alert administrators (in the app) about vendors that let paid orders fail: no answer in time, rejected, or cancelled by the vendor. One alert per vendor per week." },
  "vendors.reliability_window_days": { kind: "int", default: 30, min: 7, max: 90, description: "Reliability looks at the paid orders of the last this-many days." },
  "vendors.reliability_min_orders": { kind: "int", default: 10, min: 3, max: 500, description: "A vendor is only judged on reliability after this many paid orders in that period." },
  "vendors.reliability_min_percent": { kind: "percent", default: 85, min: 0, max: 100, description: "Alert when fewer than this percent of a vendor's paid orders went through without a vendor failure." },
  "vendors.reliability_notify_vendor": { kind: "bool", default: false, description: "Also send the vendor themselves a gentle in-app notice when they fall below the reliability level." },
  "favourites.enabled": { kind: "bool", default: true, public: true, description: "Let customers save favourite meals and vendors (hearts). When off, nothing new can be saved and the lists are empty; what customers already saved is kept and comes back when you switch it on." },
  "favourites.max_per_user": { kind: "int", default: 200, min: 10, max: 1000, description: "Most favourites (meals and vendors together) one customer can save." },
  "reorder.enabled": { kind: "bool", default: true, public: true, description: "Show \"Order again\" on past orders. It only builds a fresh cart from the current menu and prices; the customer still checks out as usual." },
  "sharing.enabled": { kind: "bool", default: true, public: true, description: "Share buttons and short links (WhatsApp, Instagram, TikTok) for vendors and meals. When off, no new links are made and the buttons are hidden; links already shared keep working." },
  "menu.stock_tracking": { kind: "bool", default: true, public: true, description: "Let vendors count portions left per meal. A meal at 0 is switched to sold out by itself, and an order cannot ask for more than what is left. When off, stock counts are ignored everywhere (nothing is deleted)." },
  "menu.low_stock_threshold": { kind: "int", default: 3, min: 0, max: 100, description: "Tell the vendor when a meal they count has this many portions left or fewer (0 = no low-stock alert; the sold-out alert is always sent)." },
  "group_orders.enabled": { kind: "bool", default: true, public: true, description: "Let customers start a group (office) order: friends join with a link, add their own meals, and the host places one order. When off, no new group can be started or joined; open groups can still be placed or cancelled by the host." },
  "group_orders.max_people": { kind: "int", default: 20, min: 2, max: 50, public: true, description: "Most people (including the host) in one group order." },
  "group_orders.max_hours": { kind: "int", default: 6, min: 1, max: 24, public: true, description: "Longest time a group order can stay open for people to add meals. After that it closes unplaced." },
  "group_orders.max_qty_per_person": { kind: "int", default: 10, min: 1, max: 50, public: true, description: "Most plates one person can add to a group order (all their meals together)." },
  "support.enabled": { kind: "bool", default: true, public: true, description: "Let customers report a problem with an order from the order page (a case the vendor and ChooLink answer). When off, the button is hidden and no new case can be opened; open cases keep working." },
  "support.report_window_hours": { kind: "int", default: 72, min: 1, max: 720, public: true, description: "How long after an order is completed (or paid, if it is still going) a customer can report a problem with it." },
  "support.whatsapp_number": { kind: "text", default: null, max: 20, phone: true, public: true, description: "ChooLink's WhatsApp support number, e.g. +233244123456. Shown as a 'Chat on WhatsApp' button with the order code filled in. Leave empty to hide the button." },
  "deals.enabled": { kind: "bool", default: true, public: true, description: "Let vendors run slow-day deals (a lower price on a meal for a time window). The vendor bears the whole discount. When off, every deal stops applying at once (nothing is deleted) and meals go back to their normal price." },
  "deals.min_discount_percent": { kind: "percent", default: 5, public: true, min: 1, max: 50, description: "Smallest discount a deal must give, so a \"deal\" is a real one." },
  "deals.max_discount_percent": { kind: "percent", default: 70, public: true, min: 10, max: 95, description: "Largest discount a vendor can give with a deal (protects vendors from typing mistakes)." },
  "deals.max_days": { kind: "int", default: 60, public: true, min: 1, max: 365, description: "Longest a single deal can run, in days." },
  "marketplace.trending_min_orders": { kind: "int", default: 5, min: 1, max: 1000, description: "Paid orders in the last 48 hours the platform needs before the Trending section shows real data instead of picks by ChooLink." },
  "support.contact_email": { kind: "text", default: null, max: 254, email: true, public: true, description: "Support email shown in the app." },
  "support.contact_phone": { kind: "text", default: null, max: 13, phone: true, public: true, description: "Support phone shown in the app (Ghana number)." },
  "maintenance.banner": { kind: "text", default: null, max: 300, public: true, description: "Optional banner shown at the top of the app (planned maintenance, holidays)." },
} as const satisfies Record<string, Def>;

export type SettingKey = keyof typeof SETTINGS;
type ValueOf<K extends SettingKey> = (typeof SETTINGS)[K] extends { options: readonly { value: infer O }[] } ? O
  : (typeof SETTINGS)[K]["default"] extends number ? number : (typeof SETTINGS)[K]["default"] extends boolean ? boolean : string | null;

const CACHE_MS = 30_000;
let cache: { at: number; values: Map<string, unknown> } | null = null;

/** Inside a transaction the settings are read once and reused for the rest of it (a checkout reads 5+ of them). */
const txCache = new WeakMap<EntityManager, Map<string, unknown>>();

async function loadAll(m?: EntityManager): Promise<Map<string, unknown>> {
  if (!m && cache && Date.now() - cache.at < CACHE_MS) return cache.values;
  if (m) { const hit = txCache.get(m); if (hit) return hit; }
  const runner = m ?? (await getDataSource());
  const rows = (await runner.query(`SELECT key, value FROM platform_settings`)) as { key: string; value: unknown }[];
  const values = new Map(rows.map((r) => [r.key, r.value]));
  if (m) txCache.set(m, values); else cache = { at: Date.now(), values };
  return values;
}

export function validateSetting(key: SettingKey, raw: unknown): unknown { return validate(key, raw); }
function validate(key: SettingKey, raw: unknown): unknown {
  const def = SETTINGS[key] as Def;
  if (def.kind === "int") {
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < def.min || raw > def.max) throw Errors.validation([{ field: "value", message: `${key} must be a whole number from ${def.min} to ${def.max}` }]);
    return raw;
  }
  if (def.kind === "percent" || def.kind === "ghs") {
    const unit = def.kind === "percent" ? "a percentage" : "an amount in cedis";
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < def.min || raw > def.max || Math.abs(raw * 100 - Math.round(raw * 100)) > 1e-6)
      throw Errors.validation([{ field: "value", message: `${key} must be ${unit} from ${def.min} to ${def.max}, with at most 2 decimals` }]);
    return Math.round(raw * 100) / 100;
  }
  if (def.kind === "choice") {
    if (typeof raw !== "string" || !def.options.some((o) => o.value === raw)) throw Errors.validation([{ field: "value", message: `${key} must be one of: ${def.options.map((o) => o.value).join(", ")}` }]);
    return raw;
  }
  if (def.kind === "bool") {
    if (typeof raw !== "boolean") throw Errors.validation([{ field: "value", message: `${key} must be true or false` }]);
    return raw;
  }
  if (raw === null) return null;
  if (typeof raw !== "string" || raw.trim().length > def.max) throw Errors.validation([{ field: "value", message: `${key} must be text of at most ${def.max} characters, or null` }]);
  const s = raw.trim();
  if (s === "") return null;
  if ("email" in def && def.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw Errors.validation([{ field: "value", message: `${key} must be an email address` }]);
  if ("date" in def && def.date) {
    const d = new Date(`${s}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s || d.getTime() > Date.now() + 86_400_000) throw Errors.validation([{ field: "value", message: `${key} must be a real date such as 2026-01-01, not in the future` }]);
  }
  if ("phone" in def && def.phone && !/^\+233[235]\d{8}$/.test(s)) throw Errors.validation([{ field: "value", message: `${key} must be a Ghana number such as +233241234567` }]);
  return s;
}

export const PlatformSettingService = {
  /** Current value (or default). Pass `m` inside a transaction to read without the cache. */
  async value<K extends SettingKey>(key: K, m?: EntityManager): Promise<ValueOf<K>> {
    const all = await loadAll(m);
    return (all.has(key) ? all.get(key) : SETTINGS[key].default) as ValueOf<K>;
  },

  async list() {
    const all = await loadAll();
    return (Object.keys(SETTINGS) as SettingKey[]).map((key) => {
      const def = SETTINGS[key] as Def;
      return { key, value: all.has(key) ? all.get(key) : def.default, default: def.default, isDefault: !all.has(key), type: def.kind, label: def.label ?? null, description: def.description,
        ...(def.kind === "int" || def.kind === "percent" || def.kind === "ghs" ? { min: def.min, max: def.max } : {}), ...(def.kind === "choice" ? { options: def.options } : {}) };
    });
  },

  /** Values the app may show before sign-in (support contacts, banner, time limits). */
  async publicValues(): Promise<Record<string, unknown>> {
    const all = await loadAll();
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(SETTINGS) as SettingKey[]) {
      const def = SETTINGS[key] as Def;
      if (def.public) out[key] = all.has(key) ? all.get(key) : def.default;
    }
    return out;
  },

  async update(actor: Actor, key: string, raw: unknown, meta: RequestMeta, approval?: { label: string }) {
    if (!(key in SETTINGS)) throw Errors.notFound("Setting");
    if (isProtectedSetting(key) && !approval) throw Errors.invalidState("This setting changes through the approval flow (PUT /admin/settings/{key} does that for you).");
    const k = key as SettingKey;
    const value = validate(k, raw);
    const db = await getDataSource();
    const before = await this.value(k);
    await db.transaction(async (m) => {
      await m.query(
        `INSERT INTO platform_settings (key, value, updated_by_user_id, updated_at) VALUES ($1, $2::jsonb, $3, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = now()`,
        [k, JSON.stringify(value), actor.userId]);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.PLATFORM_SETTING_UPDATED, entityType: "platform_setting", summary: `${k} changed${approval ? ` (${approval.label})` : ""}`, oldValues: { [k]: before }, newValues: { [k]: value }, meta }, m);
      // In the app as well as by e-mail: every other super administrator sees who changed what.
      if (MONEY_SETTING.test(k) && JSON.stringify(before) !== JSON.stringify(value)) {
        const { notify } = await import("@/lib/notifications/notify");
        const { activeSuperAdmins } = await import("@/lib/auth/superAdmins");
        const show = (v: unknown) => (v === null || v === undefined ? "empty" : typeof v === "string" ? v : JSON.stringify(v)).slice(0, 80);
        const others = (await activeSuperAdmins(m)).map((x) => x.id).filter((id) => id !== actor.userId);
        if (others.length) await notify(m, { type: "ADMIN_ALERT", userIds: others, title: `Setting changed: ${k}`.slice(0, 120), url: "/admin/settings",
          body: `${actor.firstName} ${actor.lastName} changed ${k} from ${show(before)} to ${show(value)}.`.slice(0, 500), data: { kind: "setting_changed", key: k }, dedupeKey: `setting:${k}:${Date.now()}`, push: { urgency: "normal" } });
      }
    });
    if (MONEY_SETTING.test(k)) { const { dispatchAfterCommit } = await import("@/lib/notifications/notify"); dispatchAfterCommit(); }
    cache = null;
    // Money settings: every super administrator is told by e-mail who changed what (most of all when refund approval is switched off).
    if (MONEY_SETTING.test(k) && JSON.stringify(before) !== JSON.stringify(value)) {
      const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v)).slice(0, 120);
      const off = k === "refunds.require_approval" && value === false;
      await emailSuperAdmins({ subject: `${env.appName}: ${off ? "refund approval was switched OFF" : `setting ${k} was changed`}`,
        title: off ? "Refunds are no longer waiting for approval" : "A money setting was changed",
        intro: `${actorLabel(actor)} changed ${k} from ${show(before)} to ${show(value)}.${off ? " From now on refunds are sent to Paystack automatically, without an administrator approving them." : ""} If this was not expected, change it back and look at the audit log.`,
        actionLabel: "Open settings", actionUrl: `${env.frontendUrl}/admin/settings` });
    }
    return { key: k, value };
  },
};
