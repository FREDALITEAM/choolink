import type { SmsMessage, SmsProvider, SmsSendResult } from "../smsProvider";
import { SmsSendError } from "../smsProvider";
import { normalizeGhPhoneToLocal } from "../normalizePhone";
import { checkLowCreditAlert } from "../lowCreditAlert";

const DEFAULT_MNOTIFY_URL = "https://api.mnotify.com/api/sms/quick";

interface MnotifyResponse {
  status: string; // "success" on success
  code: string; // "2000" on success
  message: string;
  summary?: {
    _id: string;
    type: string;
    total_sent: number;
    contacts: number;
    total_rejected: number;
    credit_used: number;
    credit_left: number;
  };
}

export class MnotifySmsProvider implements SmsProvider {
  private apiKey: string;
  private senderId: string;
  private sendUrl: string;
  private timeoutMs: number;

  constructor() {
    const apiKey = process.env.MNOTIFY_API_KEY;
    const senderId = process.env.MNOTIFY_SENDER;

    if (!apiKey || !senderId) {
      throw new Error("mNotify SMS provider requires MNOTIFY_API_KEY and MNOTIFY_SENDER to be set in the environment.");
    }

    this.apiKey = apiKey;
    this.senderId = senderId;
    this.sendUrl = process.env.MNOTIFY_URL || DEFAULT_MNOTIFY_URL;
    this.timeoutMs = Number(process.env.SMS_TIMEOUT_MS) || 30000;
  }

  async send(message: SmsMessage): Promise<SmsSendResult> {
    const recipient = normalizeGhPhoneToLocal(message.to);
    const url = `${this.sendUrl}?key=${encodeURIComponent(this.apiKey)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: [recipient],
          sender: this.senderId,
          message: message.body,
          is_schedule: false,
          schedule_date: "",
          // Per mNotify's docs `sms_type: "otp"` changes billing, so it is sent ONLY for one-time codes.
          ...(message.type === "otp" ? { sms_type: "otp" } : {}),
        }),
        signal: controller.signal,
      });
    } catch (err) {
      // Network failure, DNS error, or our own timeout. The request may have reached mNotify before the
      // connection dropped, so the outcome is UNCERTAIN (a retry could duplicate the message).
      const reason = err instanceof Error ? err.message : "unknown network error";
      throw new SmsSendError(`mNotify SMS request failed: ${reason}`, true, true);
    } finally {
      clearTimeout(timeout);
    }

    const body = (await response.json().catch(() => null)) as MnotifyResponse | null;

    // HTTP-level failure. 429/5xx are transient; other 4xx (bad key, malformed request) fail identically on retry.
    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      throw new SmsSendError(
        `mNotify SMS send failed (HTTP ${response.status}): ${body?.message ?? "no response body"}`,
        retryable,
        false,
        String(response.status)
      );
    }

    // HTTP 200 does not guarantee acceptance: real success is status/code in the body.
    if (!body || body.status !== "success" || body.code !== "2000") {
      throw new SmsSendError(`mNotify SMS rejected: ${body?.message ?? "unknown error"}`, false, false, body?.code);
    }

    if (body.summary && body.summary.total_rejected > 0) {
      throw new SmsSendError(`mNotify rejected the recipient (likely an invalid/blacklisted number): ${recipient}`, false, false, "REJECTED_RECIPIENT");
    }

    // Fire-and-forget: a low-credit check must never delay or fail an otherwise-successful send.
    if (body.summary) void checkLowCreditAlert(body.summary.credit_left);

    return {
      providerMessageId: body.summary?._id,
      creditLeft: body.summary?.credit_left,
      segments: body.summary && Number.isInteger(body.summary.credit_used) && body.summary.credit_used >= 1 ? body.summary.credit_used : undefined,
      raw: { status: body.status, code: body.code, message: body.message, summary: body.summary },
    };
  }
}
