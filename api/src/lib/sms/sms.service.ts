import { getSmsProvider, smsProviderName } from "./getSmsProvider";
import { SmsSendError, type SmsMessage, type SmsSendResult } from "./smsProvider";

const MAX_RETRIES = Number(process.env.SMS_MAX_RETRIES) || 3;
const BASE_DELAY_MS = Number(process.env.SMS_BASE_DELAY_MS) || 1000;

/**
 * Entry point for all outbound SMS.
 *  - sendOnce:          ONE attempt, errors propagate. Used by the SMS outbox
 *                       (lib/notifications/smsDispatcher.ts), which owns retry policy and records every attempt.
 *  - sendTransactional: retries with exponential backoff, then logs and swallows the failure. Used for
 *                       messages sent outside the outbox, where a broken SMS
 *                       gateway must never fail or roll back the business operation.
 */
export class SmsService {
  static providerName(): string {
    return smsProviderName();
  }

  static async sendOnce(message: SmsMessage): Promise<SmsSendResult> {
    return getSmsProvider().send(message);
  }

  static async sendTransactional(to: string, body: string): Promise<void> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        await getSmsProvider().send({ to, body, type: "notification" });
        return;
      } catch (err) {
        lastError = err;
        const retryable = err instanceof SmsSendError ? err.retryable : true;
        console.warn(`SmsService: attempt ${attempt}/${MAX_RETRIES} failed (${err instanceof Error ? err.message : "error"})`);
        if (!retryable) break;
        if (attempt < MAX_RETRIES) await new Promise((res) => setTimeout(res, BASE_DELAY_MS * 2 ** (attempt - 1)));
      }
    }
    console.error("SmsService: giving up on transactional SMS after retries", lastError);
  }
}
