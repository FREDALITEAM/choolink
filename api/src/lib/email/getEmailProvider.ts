import type { EmailProvider } from "./emailProvider";
import { ConsoleEmailProvider } from "./providers/consoleEmailProvider";
import { SmtpEmailProvider } from "./providers/smtpEmailProvider";
import { BrevoEmailProvider } from "./providers/brevoEmailProvider";

let cachedProvider: EmailProvider | undefined;

export function getEmailProvider(): EmailProvider {
  if (cachedProvider) return cachedProvider;

  const providerName = process.env.EMAIL_PROVIDER ?? "console";

  switch (providerName) {
    case "smtp":
      cachedProvider = new SmtpEmailProvider();
      break;
    case "brevo":
      cachedProvider = new BrevoEmailProvider();
      break;
    case "console":
      if (process.env.NODE_ENV === "production") {
        // Never silently drop invitation / reset emails in production.
        throw new Error('EMAIL_PROVIDER must be "smtp" or "brevo" in production.');
      }
      cachedProvider = new ConsoleEmailProvider();
      break;
    default:
      throw new Error(`Unknown EMAIL_PROVIDER "${providerName}". Expected "console", "smtp" or "brevo".`);
  }

  if (!cachedProvider) {
    throw new Error(`Failed to initialize email provider "${providerName}".`);
  }

  return cachedProvider;
}