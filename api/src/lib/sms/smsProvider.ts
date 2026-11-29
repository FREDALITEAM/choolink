export interface SmsMessage {
  to: string; // Ghana local (0241234567) or E.164 (+233241234567); providers normalise
  body: string;
  /** "otp" changes billing at mNotify and must only be used for one-time codes. Default: "notification". */
  type?: "otp" | "notification";
}

export interface SmsSendResult {
  /** Provider's reference for the message / batch, used to match delivery reports. */
  providerMessageId?: string;
  /** Remaining account credit, when the provider reports it. */
  creditLeft?: number;
  /** Credits (≈ segments) consumed by this message, when reported. */
  segments?: number;
  /** Small sanitised excerpt of the provider response for diagnostics. Never includes credentials. */
  raw?: Record<string, unknown>;
}

export interface SmsProvider {
  /** Single send attempt. Throws SmsSendError on failure. No retries here: retries are the caller's policy. */
  send(message: SmsMessage): Promise<SmsSendResult>;
}

/**
 * Providers throw this (rather than a plain Error) when they can tell whether the failure is worth
 * retrying and whether the provider may nevertheless have accepted the message.
 *  - retryable:  a retry could succeed (5xx, 429, network).
 *  - uncertain:  outcome unknown (timeout / connection dropped after sending): the message MAY have been
 *                accepted, so a retry can produce a duplicate SMS.
 */
export class SmsSendError extends Error {
  constructor(message: string, public readonly retryable: boolean, public readonly uncertain = false, public readonly code?: string) {
    super(message);
    this.name = "SmsSendError";
  }
}
