import type { EmailMessage, EmailProvider } from "../emailProvider";

// Logs the email instead of sending it. Used when EMAIL_PROVIDER=console
// (local dev) or when no SMTP credentials are configured. getEmailProvider() refuses to use
// it when NODE_ENV=production, so emails can never be silently dropped there.
export class ConsoleEmailProvider implements EmailProvider {
  async send(message: EmailMessage): Promise<void> {
    console.log("──────── [ConsoleEmailProvider] Email not actually sent ────────");
    console.log(`To:      ${message.to}`);
    console.log(`Subject: ${message.subject}`);
    console.log(message.text);
    console.log("───────────────────────────────────────────────────────────────");
  }
}
