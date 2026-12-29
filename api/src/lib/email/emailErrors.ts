/**
 * What a failed email send means for a batch. Providers throw plain errors, so this reads the HTTP status Brevo puts in its message
 * ("Brevo send failed (429): ...") or the SMTP reply code / network code nodemailer attaches.
 *  - PERMANENT: this recipient will never work (bad address, rejected): do not retry.
 *  - TRANSIENT: the provider or our account has a problem that is not about this recipient (rate limit, outage, bad key, no credit): retry later.
 *  - UNKNOWN: a timeout or dropped connection; the mail MAY have been accepted, so retrying could send it twice.
 */
export type EmailFailure = { kind: "PERMANENT" | "TRANSIENT" | "UNKNOWN"; message: string };

const MAYBE_SENT = new Set(["ETIMEDOUT", "ESOCKET", "ECONNRESET", "EPIPE", "ETIMEOUT"]);
const NOT_SENT = new Set(["ECONNREFUSED", "EDNS", "ENOTFOUND", "EAI_AGAIN", "ECONNECTION", "EAUTH"]);
/** SMTP replies that are about our login or policy, not about the recipient. */
const SMTP_OURS = new Set([530, 534, 535, 538]);
/** HTTP statuses that are about our account or the provider's load, not about the recipient. */
const HTTP_OURS = new Set([401, 402, 403, 408, 429]);

export function classifyEmailError(err: unknown): EmailFailure {
  const e = err as { message?: string; name?: string; code?: string; responseCode?: number } | null;
  const message = String(e?.message ?? "Email failed").replace(/\s+/g, " ").slice(0, 300);
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return { kind: "UNKNOWN", message: "The email service did not answer in time" };
  if (e?.code && MAYBE_SENT.has(e.code)) return { kind: "UNKNOWN", message };
  if (e?.code && NOT_SENT.has(e.code)) return { kind: "TRANSIENT", message };
  if (typeof e?.responseCode === "number") { // SMTP
    const c = e.responseCode;
    if (c >= 400 && c < 500) return { kind: "TRANSIENT", message };
    return { kind: SMTP_OURS.has(c) ? "TRANSIENT" : "PERMANENT", message };
  }
  const http = Number(/\((\d{3})\)/.exec(message)?.[1]);
  if (Number.isFinite(http) && http > 0) {
    if (http >= 500 || HTTP_OURS.has(http)) return { kind: "TRANSIENT", message };
    return { kind: "PERMANENT", message };
  }
  return { kind: "TRANSIENT", message };
}
