import { checkRateLimit, type RateLimitResult } from "./inMemoryRateLimiter";
import { Errors } from "@/lib/errors/errors";
import { env } from "@/config/env";

export interface RateRule { name: string; limit: number; windowMs: number }
const MIN = 60_000;

/** Central catalogue of every rate-limit rule used by the API. */
export const RateRules = {
  // Public / unauthenticated
  PUBLIC_DEFAULT:   { name: "public",        limit: 120, windowMs: MIN },
  LOGIN_IP:         { name: "login-ip",      limit: 30,  windowMs: 15 * MIN },
  LOGIN_ACCOUNT:    { name: "login-acct",    limit: 8,   windowMs: 15 * MIN },
  REGISTER_IP:      { name: "register-ip",   limit: 10,  windowMs: 60 * MIN },
  OTP_SEND_IP:      { name: "otp-send-ip",   limit: 15,  windowMs: 60 * MIN },
  OTP_SEND_PHONE:   { name: "otp-send-ph",   limit: 5,   windowMs: 60 * MIN },
  OTP_VERIFY:       { name: "otp-verify",    limit: 20,  windowMs: 15 * MIN },
  REFRESH:          { name: "refresh",       limit: 60,  windowMs: 15 * MIN },
  TOKEN_REDEEM:     { name: "token-redeem",  limit: 15,  windowMs: 15 * MIN },
  WEBHOOK:          { name: "webhook",       limit: 300, windowMs: MIN },
  /** Opening a Pay for Me / community link (token guessing protection). */
  PAY_LINK_VIEW:    { name: "pay-link",      limit: 60,  windowMs: 10 * MIN },
  PAY_LINK_BAD:     { name: "pay-link-bad",  limit: 20,  windowMs: 15 * MIN },
  GUEST_PAYMENT:    { name: "guest-pay",     limit: 15,  windowMs: 10 * MIN },
  DELIVERY_LINK:    { name: "delivery-link", limit: 20,  windowMs: 15 * MIN },
  MARKET_SEARCH:    { name: "market",        limit: 240, windowMs: MIN },
  // Authenticated
  AUTHED_DEFAULT:   { name: "authed",        limit: 300, windowMs: MIN },
  AUTHED_WRITE:     { name: "authed-write",  limit: 120, windowMs: MIN },
  ORDER_CREATE:     { name: "order-create",  limit: 30,  windowMs: 10 * MIN },
  HANDOVER_VERIFY:  { name: "handover",      limit: 30,  windowMs: 10 * MIN },
  COMMUNITY_POST:   { name: "community",     limit: 5,   windowMs: 60 * MIN },
  REPORT:           { name: "report",        limit: 20,  windowMs: 60 * MIN },
  THANK_YOU:        { name: "thank-you",     limit: 10,  windowMs: 60 * MIN },
  UPLOAD:           { name: "upload",        limit: 40,  windowMs: 10 * MIN },
  EXPORT:           { name: "export",        limit: 10,  windowMs: 10 * MIN },
  PASSWORD_CHANGE:  { name: "pwd-change",    limit: 5,   windowMs: 15 * MIN },
  PUSH_SUBSCRIBE:   { name: "push-sub",      limit: 30,  windowMs: 10 * MIN },
  PUSH_TEST:        { name: "push-test",     limit: 5,   windowMs: 10 * MIN },
  EXPENSE_WRITE:    { name: "expense-write", limit: 40,  windowMs: 10 * MIN },
  MESSAGE_PREVIEW:  { name: "msg-preview",   limit: 60,  windowMs: 10 * MIN },
  MESSAGE_SEND:     { name: "msg-send",      limit: 10,  windowMs: 60 * MIN },
  MESSAGE_TEST:     { name: "msg-test",      limit: 10,  windowMs: 10 * MIN },
  UNSUBSCRIBE:      { name: "unsubscribe",   limit: 30,  windowMs: 15 * MIN },
  INVITE:           { name: "invite",        limit: 60,  windowMs: 60 * MIN },
  PAYMENT_START:    { name: "pay-start",     limit: 20,  windowMs: 10 * MIN },
  PAYMENT_STATUS:   { name: "pay-status",    limit: 60,  windowMs: 10 * MIN },
  REFUND_ACTION:    { name: "refund",        limit: 30,  windowMs: 10 * MIN },
} as const satisfies Record<string, RateRule>;

let warnedOff = false;

/** Throws 429 (with Retry-After) when `identity` exceeded `rule`. No-op when RATE_LIMIT_ENABLED=false. */
export function enforceRateLimit(rule: RateRule, identity: string): RateLimitResult {
  if (!env.rateLimitEnabled) {
    if (env.isProd && !warnedOff) { warnedOff = true; console.warn("[rate-limit] RATE_LIMIT_ENABLED=false in production: brute-force and abuse limits are OFF"); }
    return { allowed: true, remaining: rule.limit, retryAfterMs: 0 };
  }
  const result = checkRateLimit(`${rule.name}:${identity}`, rule.limit, rule.windowMs);
  if (!result.allowed) throw Errors.tooManyRequests(result.retryAfterMs / 1000);
  return result;
}
