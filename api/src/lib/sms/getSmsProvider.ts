import type { SmsProvider } from "./smsProvider";
import { ConsoleSmsProvider } from "./providers/consoleSmsProvider";
import { MnotifySmsProvider } from "./providers/mnotifySmsProvider";

let cachedProvider: SmsProvider | undefined;

export const smsProviderName = (): string => (process.env.SMS_PROVIDER ?? "console").trim().toLowerCase();

export function getSmsProvider(): SmsProvider {
  if (cachedProvider) return cachedProvider;

  const providerName = smsProviderName();
  switch (providerName) {
    case "mnotify":
      cachedProvider = new MnotifySmsProvider();
      break;
    case "console":
      if (process.env.NODE_ENV === "production") {
        // Never silently "send" SMS to the console in production: that would drop every notification.
        throw new Error('SMS_PROVIDER must be "mnotify" in production.');
      }
      cachedProvider = new ConsoleSmsProvider();
      break;
    default:
      throw new Error(`Unknown SMS_PROVIDER "${providerName}". Expected "console" or "mnotify".`);
  }
  return cachedProvider;
}
