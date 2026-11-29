import type { EmailMessage, EmailProvider } from "../emailProvider";

/**
 * EMAIL_FROM_ADDRESS may be a plain address ("no-reply@choolink.com") or the usual display form ("ChooLink <no-reply@choolink.com>").
 * Brevo wants the name and the address as separate fields.
 */
export function parseSender(from: string): { email: string; name?: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(from);
  const email = (m ? m[2] : from).trim();
  const name = m ? m[1].trim() : "";
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
    throw new Error('EMAIL_FROM_ADDRESS must be an email address such as no-reply@choolink.com or "ChooLink <no-reply@choolink.com>".');
  }
  return name ? { email, name } : { email };
}

export class BrevoEmailProvider implements EmailProvider {
  private apiKey: string;
  private sender: { email: string; name?: string };

  constructor() {
    const apiKey = process.env.BREVO_API_KEY;
    const from = process.env.EMAIL_FROM_ADDRESS;

    if (!apiKey || !from) {
      throw new Error(
        "Brevo email provider requires BREVO_API_KEY and EMAIL_FROM_ADDRESS to be set in the environment."
      );
    }

    this.apiKey = apiKey;
    this.sender = parseSender(from);
  }

  async send(message: EmailMessage): Promise<void> {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "api-key": this.apiKey,
      },
      body: JSON.stringify({
        sender: this.sender,
        to: [{ email: message.to }],
        subject: message.subject,
        htmlContent: message.html,
        textContent: message.text,
      }),
      signal: AbortSignal.timeout(10_000), // a stalled connection must not hold up the job that is sending
    });

    const responseBody = await response.text();
    // console.log(`Brevo API response (${response.status}):`, responseBody);

    if (!response.ok) {
      throw new Error(`Brevo send failed (${response.status}): ${responseBody}`);
    }
  }
}