/**
 * Central, typed access to environment variables.
 * Values are read lazily (functions, not top-level constants) so `next build`
 * does not fail when runtime secrets are absent from the build environment.
 *
 * Business rules that the operator may change at run time (commission, acceptance window, link expiry, ...) are NOT here:
 * they are platform settings stored in the database (see modules/platform-setting). Only infrastructure lives in env.
 */
function str(name: string, fallback = ""): string {
  return (process.env[name] ?? fallback).trim();
}
function int(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name]?.trim().toLowerCase();
  if (v === undefined || v === "") return fallback;
  return v === "true" || v === "1" || v === "yes";
}

export const env = {
  get isProd() { return process.env.NODE_ENV === "production"; },
  get appName() { return str("APP_NAME", "ChooLink"); },
  /** Base URL of the PWA; payment return pages, Pay for Me links and email links are built from it. */
  get frontendUrl() { return str("FRONTEND_URL", "http://localhost:3001").replace(/\/+$/, ""); },
  get supportEmail() { return str("SUPPORT_EMAIL"); },

  // --- auth
  get jwtAccessSecret() {
    const s = str("JWT_ACCESS_SECRET");
    if (s.length < 32) throw new Error("JWT_ACCESS_SECRET must be set and at least 32 characters long");
    return s;
  },
  get jwtAccessExpires() { return str("JWT_ACCESS_EXPIRES", "15m"); },
  get refreshTokenTtlDays() { return int("REFRESH_TOKEN_TTL_DAYS", 30); },
  get maxSessionsPerUser() { return int("MAX_SESSIONS_PER_USER", 5); },
  get bcryptRounds() { return int("BCRYPT_ROUNDS", 12); },
  get activationTokenTtlHours() { return int("ACTIVATION_TOKEN_TTL_HOURS", 72); },
  get maxFailedLogins() { return int("MAX_FAILED_LOGINS", 5); },
  get lockoutMinutes() { return int("LOCKOUT_MINUTES", 15); },
  /** One-time SMS codes (phone verification, password reset). */
  get otpTtlMinutes() { return int("OTP_TTL_MINUTES", 10); },
  get otpMaxAttempts() { return int("OTP_MAX_ATTEMPTS", 5); },
  get otpResendSeconds() { return int("OTP_RESEND_SECONDS", 60); },

  // --- networking
  get trustedProxyCount() { return int("TRUSTED_PROXY_COUNT", 1); },
  /** Shared with the web app (BFF): it signs the visitor IP it forwards (x-choolink-client-ip*). At least 32 characters; unset = not used. */
  get bffClientIpSecret() { const v = process.env.BFF_CLIENT_IP_SECRET?.trim(); return v && v.length >= 32 ? v : null; },
  get rateLimitEnabled() { return bool("RATE_LIMIT_ENABLED", true); },

  // --- background jobs
  get cronSecret() { return str("CRON_SECRET"); },
  /** How often your scheduler calls POST /cron/tick (minutes). Only used to time the vendor "still waiting" reminder so that it falls on the last tick before an order times out. */
  get cronIntervalMinutes() { return Math.min(60, int("CRON_INTERVAL_MINUTES", 10)); },

  // --- sms behaviour
  get smsMaxAttempts() { return int("SMS_MAX_ATTEMPTS", 3); },

  // --- push notifications (Web Push / VAPID). ALWAYS ON for ChooLink: there is no switch. The VAPID keys are required in production.
  /** "webpush" (real delivery) or "console" (prints to the log; refused in production). */
  get pushProvider() { return str("PUSH_PROVIDER", "webpush").toLowerCase(); },
  get vapidPublicKey() { return str("VAPID_PUBLIC_KEY"); },
  get vapidPrivateKey() { return str("VAPID_PRIVATE_KEY"); },
  /** A mailto: address or https URL that push services can use to contact the operator. Defaults to SUPPORT_EMAIL. */
  get vapidSubject() {
    const s = str("VAPID_SUBJECT");
    if (s) return s;
    const mail = str("SUPPORT_EMAIL");
    return mail ? `mailto:${mail}` : "";
  },
  get pushMaxAttempts() { return int("PUSH_MAX_ATTEMPTS", 4); },
  get pushMaxDevicesPerUser() { return int("PUSH_MAX_DEVICES_PER_USER", 10); },
  get pushTimeoutMs() { return int("PUSH_TIMEOUT_MS", 10000); },
  /** Extra push-service hostnames (comma separated, suffix match) accepted as device endpoints, on top of the built-in browser vendors. */
  get pushExtraEndpointHosts() { return (process.env.PUSH_EXTRA_ENDPOINT_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean); },

  /** 32-byte key, base64 (generate with `npm run keys:data`). Encrypts vendors' Ghana Card numbers and payout account numbers at rest. */
  get dataEncryptionKey() { return str("DATA_ENCRYPTION_KEY"); },

  // --- payments (Paystack). Online payment is unavailable until PAYSTACK_SECRET_KEY is set.
  get paystackSecretKey() { return str("PAYSTACK_SECRET_KEY"); },
  get paystackBaseUrl() { return str("PAYSTACK_BASE_URL", "https://api.paystack.co"); },
  /**
   * Paystack needs an email address on every transaction. Guest payers (Pay for Me, community) may give none; they are then sent as
   * `pay+<reference>@<this domain>`. Use a domain you own (Paystack may email a receipt to it). Defaults to "guest.choolink.app".
   */
  get paymentGuestEmailDomain() { return str("PAYMENT_GUEST_EMAIL_DOMAIN", "guest.choolink.app").toLowerCase(); },
};
