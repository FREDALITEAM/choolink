import { randomUUID } from "crypto";
import type { SmsMessage, SmsProvider, SmsSendResult } from "../smsProvider";

/** Development provider: prints the SMS instead of sending it. Never used when SMS_PROVIDER=mnotify. */
export class ConsoleSmsProvider implements SmsProvider {
  async send(message: SmsMessage): Promise<SmsSendResult> {
    console.log("──────── [ConsoleSmsProvider] SMS not actually sent ────────");
    console.log(`To:      ${message.to}`);
    console.log(message.body);
    console.log("──────────────────────────────────────────────────────────");
    return { providerMessageId: `console-${randomUUID()}`, segments: Math.max(1, Math.ceil(message.body.length / 160)) };
  }
}
