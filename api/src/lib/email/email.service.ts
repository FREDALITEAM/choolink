import { getEmailProvider } from "./getEmailProvider";
import { adminActivationTemplate, noticeTemplate, thankYouTemplate, passwordChangedTemplate } from "./templates";

type Message = { subject: string; html: string; text: string };

/**
 * Single entry point for all outbound email. Customers mostly hear from ChooLink by in-app notification, push and SMS; email is used for
 * administrators and for people who gave an address. Failures are logged and swallowed by design: an email outage must never roll back
 * or fail a business operation.
 */
export class EmailService {
  private static async safeSend(to: string | null | undefined, message: Message): Promise<boolean> {
    if (!to) return false;
    try {
      await getEmailProvider().send({ to, ...message });
      return true;
    } catch (err) {
      console.error(`EmailService: failed to send "${message.subject}"`, err instanceof Error ? err.message : err);
      return false;
    }
  }

  static sendNotice(to: string | null | undefined, p: Parameters<typeof noticeTemplate>[0]) {
    return this.safeSend(to, noticeTemplate(p));
  }
  static sendThankYou(to: string | null | undefined, p: Parameters<typeof thankYouTemplate>[0]) {
    return this.safeSend(to, thankYouTemplate(p));
  }
  static sendAdminActivation(to: string, p: Parameters<typeof adminActivationTemplate>[0]) {
    return this.safeSend(to, adminActivationTemplate(p));
  }
  static sendPasswordChanged(to: string | null | undefined, p: Parameters<typeof passwordChangedTemplate>[0]) {
    return this.safeSend(to, passwordChangedTemplate(p));
  }
}
