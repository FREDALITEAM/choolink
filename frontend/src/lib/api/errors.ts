import type { ApiErrorDetail } from "./types/common";

export const NETWORK_CODE = "CLIENT_NETWORK";
export const OFFLINE_MESSAGE = "You're offline. Check your connection and try again.";
export const UNREACHABLE_MESSAGE =
  "We couldn't reach ChooLink. Check your connection and try again.";
const GENERIC = "Something went wrong. Please try again.";

type ApiErrorInit = {
  status: number;
  code: string;
  key: string;
  message: string;
  details?: ApiErrorDetail[];
  requestId?: string;
  retryAfterSeconds?: number;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly key: string;
  readonly details: ApiErrorDetail[];
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.key = init.key;
    this.details = init.details ?? [];
    this.requestId = init.requestId;
    this.retryAfterSeconds = init.retryAfterSeconds;
  }

  get isNetwork() {
    return this.code === NETWORK_CODE;
  }
}

// Codes whose server message already carries the specifics a person needs (password rules, attempts left, state).
const SERVER_MESSAGE_CODES = new Set([
  "CHL_E0003", // VALIDATION_FAILED: the field details say what is wrong
  "CHL_E0207", // WEAK_PASSWORD
  "CHL_E0211", // INVALID_CODE
  "CHL_E0212", // CODE_RESEND_TOO_SOON
  "CHL_E0015", // INVALID_STATE
  "CHL_E0308", // LAST_ADMIN_PROTECTED: names what is protected (role or account)
  "CHL_E0601", // ORDER_INVALID_STATUS
  "CHL_E0602", // HANDOVER_CODE_INVALID: "Wrong code. 4 attempts left."
  "CHL_E0603", // HANDOVER_LOCKED: says ChooLink support must confirm the handover
  "CHL_E1010", // REFUND_NOT_ALLOWED: says how much can still be refunded
  "CHL_E0604", // ORDER_NOT_PAYABLE: says why (expired, already paid, vendor cannot receive payments)
]);

// Keys win over codes: several errors share a code but need their own wording.
const BY_KEY: Record<string, string> = {
  invalid_credentials: "Incorrect phone number, email or password.",
  phone_not_verified: "Confirm your phone number first. We can send you a new code.",
  account_inactive: "This account has been deactivated. Please contact ChooLink support.",
  token_expired: "Your session has expired. Please sign in again.",
  session_expired: "Your session has expired. Please sign in again.",
  unauthorized: "Please sign in to continue.",
  forbidden: "You don't have access to this.",
  validation_failed: "Please check the highlighted fields.",
  service_unavailable: "ChooLink is temporarily unavailable. Please try again in a moment.",
  internal_server_error: "Something went wrong on our side. Please try again.",
  acceptance_window_passed:
    "The vendor didn't respond in time, so this order can no longer be accepted.",
  delivery_zone_required: "Choose a delivery area to continue.",
  delivery_zone_unavailable: "This vendor doesn't deliver to that area.",
  community_disabled: "Community requests aren't available right now.",
  vendor_uses_logo:
    "Your store logo is your profile picture. Change it in your storefront settings.",
  policy_version_outdated: "The policy was updated, please read it again.",
  refund_policy_not_accepted: "Read and accept the current vendor refund policy to continue.",
  payment_provider_error: "We couldn't reach Paystack. Please try again in a moment.",
  own_store_order: "You can't order from your own store.",
};

const BY_CODE: Record<string, string> = {
  CHL_E0002: "Something in that request wasn't right. Please check and try again.",
  CHL_E0004: "Nothing was sent. Please fill in the form and try again.",
  CHL_E0005: "We couldn't find what you were looking for.",
  CHL_E0006: "That upload is too large.",
  CHL_E0007: "We couldn't find that. It may have been removed.",
  CHL_E0009: "That already exists.",
  CHL_E0011: "Something went wrong on our side. Please try again.",
  CHL_E0012: "That can't be changed because something else depends on it.",
  CHL_E0013: "This was changed by someone else. Reload and try again.",
  CHL_E0014: "That can't be done right now.",
  CHL_E0017: "ChooLink is temporarily unavailable. Please try again in a moment.",
  CHL_E0018: "That file type isn't supported.",
  CHL_E0020: "Something is not set up correctly on our side. Please try again later.",
  CHL_E0021: "That can't be removed while other things depend on it.",
  CHL_E0200: "Please sign in to continue.",
  CHL_E0201: "You don't have access to this.",
  CHL_E0202: "Incorrect phone number, email or password.",
  CHL_E0203: "Your session has expired. Please sign in again.",
  CHL_E0204: "This link or code is no longer valid.",
  CHL_E0205: "Your session has expired. Please sign in again.",
  CHL_E0210: "Confirm your phone number first. We can send you a new code.",
  CHL_E0301: "This account has been deactivated. Please contact ChooLink support.",
  CHL_E0302: "An account with this phone number already exists. Sign in or reset your password.",
  CHL_E0303: "This email address is already used by another account.",
  CHL_E0308: "The last administrator can't be changed or removed.",
  CHL_E0309: "That role can't be assigned to this person.",
  CHL_E0401: "This vendor hasn't been verified yet.",
  CHL_E0402: "This vendor is suspended. Please contact ChooLink support.",
  CHL_E0403: "Choose which vendor you're working for.",
  CHL_E0404: "There's already an application for this vendor.",
  CHL_E0405: "Payout details need to be set up first.",
  CHL_E0406: "Only the vendor's owner can do this.",
  CHL_E0501:
    "This vendor is closed right now, so the order can't be placed or paid. Try again when they open.",
  CHL_E0502: "A meal in your order is sold out. Remove it to continue.",
  CHL_E0503: "An extra in your order isn't available any more. Remove it to continue.",
  CHL_E0504: "That pickup or delivery option isn't available from this vendor.",
  CHL_E0505: "An order can only include meals from one vendor.",
  CHL_E0506: "You've reached the photo limit for this meal.",
  CHL_E0602: "That code isn't right. Check it and try again.",
  CHL_E0603: "Too many wrong codes. Please try again later.",
  CHL_E0604: "This order can't be paid for right now.",
  CHL_E0605: "This order can't be cancelled any more.",
  CHL_E0606: "You can't order from your own store.",
  CHL_E0701: "This payment link isn't valid.",
  CHL_E0702: "This payment link has expired.",
  CHL_E0703: "This request has already been paid.",
  CHL_E0710: "This community request is closed.",
  CHL_E0711: "Someone else is already paying for this meal.",
  CHL_E0712: "You've reached the community limit for now. Please try again later.",
  CHL_E0713: "You can't use community requests right now.",
  CHL_E0810: "Notifications aren't available on this device.",
  CHL_E0811: "No device is registered for notifications.",
  CHL_E0901: "That file couldn't be used. Choose a different one.",
  CHL_E1001:
    "Online payment is switched off right now. Your order is not charged. Please try again later.",
  CHL_E1002:
    "We're still waiting for Paystack to confirm. This can take a minute. We'll notify you.",
  CHL_E1003:
    "A payment for this order is already open. Finish it in the Paystack tab, or check the order in a minute.",
  CHL_E1010: "This refund can't be processed.",
  CHL_E1020: "We couldn't set up the payout. Check the details and try again.",
  CHL_E9999: "Something went wrong on our side. Please try again.",
};

export function tooManyAttemptsMessage(seconds?: number): string {
  if (!seconds || seconds < 1) return "Too many attempts. Please try again shortly.";
  if (seconds >= 120) return `Too many attempts. Try again in ${Math.ceil(seconds / 60)} minutes.`;
  const s = Math.ceil(seconds);
  return `Too many attempts. Try again in ${s} ${s === 1 ? "second" : "seconds"}.`;
}

/** The friendly ChooLink wording for an error; falls back to the server's message, then a generic line. */
export function friendlyMessage(input: {
  status: number;
  code: string;
  key: string;
  message?: string;
  retryAfterSeconds?: number;
}): string {
  const server = input.message?.trim();
  if (server && SERVER_MESSAGE_CODES.has(input.code)) return server;
  if (input.status === 429) return tooManyAttemptsMessage(input.retryAfterSeconds);
  return BY_KEY[input.key] ?? BY_CODE[input.code] ?? (server || GENERIC);
}

/** Builds an ApiError from a parsed backend error body (or whatever came back instead). */
export function apiErrorFromBody(
  status: number,
  body: unknown,
  retryAfterHeader?: string | null,
): ApiError {
  const b = isRecord(body) ? body : {};
  const code = typeof b.code === "string" ? b.code : `HTTP_${status}`;
  const key = typeof b.key === "string" ? b.key : `http_${status}`;
  const retry = retryAfterHeader ? Number(retryAfterHeader) : undefined;
  const retryAfterSeconds = retry !== undefined && Number.isFinite(retry) ? retry : undefined;
  const details = Array.isArray(b.details)
    ? b.details.filter(isDetail).map((d) => ({ field: d.field, message: d.message }))
    : [];
  return new ApiError({
    status,
    code,
    key,
    message: friendlyMessage({
      status,
      code,
      key,
      message: typeof b.message === "string" ? b.message : undefined,
      retryAfterSeconds,
    }),
    details,
    requestId: typeof b.requestId === "string" ? b.requestId : undefined,
    retryAfterSeconds,
  });
}

export function networkError(online: boolean): ApiError {
  return new ApiError({
    status: 0,
    code: NETWORK_CODE,
    key: "network",
    message: online ? UNREACHABLE_MESSAGE : OFFLINE_MESSAGE,
  });
}

/** Anything thrown, as a message that is safe to show. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : GENERIC;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isDetail(v: unknown): v is { field?: string; message: string } {
  return (
    isRecord(v) &&
    typeof v.message === "string" &&
    (v.field === undefined || typeof v.field === "string")
  );
}
