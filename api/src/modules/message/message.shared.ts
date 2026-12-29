import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";

export const CHANNELS = ["EMAIL", "SMS", "PUSH"] as const;
export type Channel = (typeof CHANNELS)[number];
export const GROUP_TYPES = ["ADMIN", "VENDOR", "CUSTOMER"] as const;
export type GroupType = (typeof GROUP_TYPES)[number];
export const KINDS = ["SERVICE", "PROMOTIONAL"] as const;
export type Kind = (typeof KINDS)[number];

/** Store statuses an "all vendors" message may target (default: live stores only). */
export const VENDOR_STATUSES = ["VERIFIED", "PENDING_REVIEW", "CHANGES_REQUESTED", "REJECTED", "SUSPENDED"] as const;

export interface AudienceGroup {
  type: GroupType;
  mode: "ALL" | "SELECTED";
  /** SELECTED only: user ids (ADMIN, CUSTOMER) or vendor ids (VENDOR). */
  ids?: string[];
  /** VENDOR only: also message store staff, not just the owner. */
  includeStaff?: boolean;
  /** VENDOR + ALL only: which store statuses. */
  statuses?: string[];
}

export interface EmailContent { subject: string; body: string; actionLabel?: string; actionUrl?: string }
export interface SmsContent { text: string }
export interface PushContent { title: string; body: string; url: string }
export interface MessageContent { email?: EmailContent; sms?: SmsContent; push?: PushContent }

/** Skip reasons, in the words the admin screen shows. */
export const SKIP_REASONS: Record<string, string> = {
  NO_EMAIL: "No email address",
  EMAIL_NOT_VERIFIED: "Email address not confirmed",
  NO_PHONE: "No phone number",
  INVALID_PHONE: "Phone number is not a valid Ghana number",
  PHONE_NOT_VERIFIED: "Phone number not confirmed",
  OPTED_OUT: "Chose not to receive offers and news",
  USER_INACTIVE: "Account is no longer active",
  CONTACT_CHANGED: "Changed their email or phone after the message was queued",
};

export const EMAIL_SKIPS = ["NO_EMAIL", "EMAIL_NOT_VERIFIED", "OPTED_OUT"] as const;
export const SMS_SKIPS = ["NO_PHONE", "INVALID_PHONE", "PHONE_NOT_VERIFIED", "OPTED_OUT"] as const;
export const PUSH_SKIPS = ["OPTED_OUT"] as const;

export const MAX_SELECTED_IDS = 500;
export const CAMPAIGN_LIFETIME_HOURS = 24;
export const RETRY_MAX_AGE_DAYS = 3;

// ── masking: the admin sees enough to recognise a person, not a copyable contact list ──
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  return `${local.slice(0, 1)}***@${domain}`;
}
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return "***";
  return `+${digits.slice(0, 3)} ${digits.slice(3, 5)} *** ${digits.slice(-4)}`;
}

// ── links: only to ChooLink's own site ──
const LINK_BAD = /[\u0000-\u0020\u007f\\]/;

/** The path (with query) of a link into ChooLink's own site, or null. Accepts "/orders" or "https://<our host>/orders". */
export function ownPath(raw: string): string | null {
  const s = raw.trim();
  if (!s || s.length > 300 || LINK_BAD.test(s)) return null;
  if (s.startsWith("/")) return s.startsWith("//") ? null : s;
  try {
    const own = new URL(env.frontendUrl);
    const u = new URL(s);
    if (u.username || u.password || u.host.toLowerCase() !== own.host.toLowerCase() || u.protocol !== own.protocol) return null;
    return `${u.pathname}${u.search}${u.hash}` || "/";
  } catch { return null; }
}
export const ownUrl = (path: string) => `${env.frontendUrl}${path}`;
export function ownHost(): string { try { return new URL(env.frontendUrl).host; } catch { return env.frontendUrl; } }

// ── unsubscribe links (no login needed, so the link carries a signature) ──
const sig = (userId: string) => createHmac("sha256", env.jwtAccessSecret).update(`unsubscribe:${userId}`).digest("base64url");
export function unsubscribeToken(userId: string): string { return `${Buffer.from(userId).toString("base64url")}.${sig(userId)}`; }
export function readUnsubscribeToken(token: string): string | null {
  const [a, b, extra] = token.split(".");
  if (!a || !b || extra !== undefined) return null;
  let userId: string;
  try { userId = Buffer.from(a, "base64url").toString("utf8"); } catch { return null; }
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  const want = Buffer.from(sig(userId));
  const got = Buffer.from(b);
  return want.length === got.length && timingSafeEqual(want, got) ? userId : null;
}
export const unsubscribeUrl = (userId: string) => ownUrl(`/unsubscribe?token=${unsubscribeToken(userId)}`);

/** Same message to the same audience by the same admin: caught as a double send. */
export function contentHash(parts: { kind: Kind; audience: AudienceGroup[]; channels: Channel[]; content: MessageContent }): string {
  const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canon(x)])) : v;
  const audience = parts.audience.map((g) => ({ ...g, ids: g.ids ? [...g.ids].sort() : undefined, statuses: g.statuses ? [...g.statuses].sort() : undefined }))
    .sort((a, b) => a.type.localeCompare(b.type));
  return createHash("sha256").update(JSON.stringify(canon({ k: parts.kind, a: audience, c: [...parts.channels].sort(), t: parts.content }))).digest("hex");
}
