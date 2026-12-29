import type { EmailMessage } from "./emailProvider";
import { env } from "@/config/env";

type Template = Omit<EmailMessage, "to">;

// ChooLink brand: deep navy and warm gold on soft off-white.
const NAVY = "#102D59";
const GOLD = "#DDAF36";
const INK = "#333333";
const MUTED = "#667085";
const BORDER = "#E3E8F0";
const BACKGROUND = "#F5F7FA";

/** Escapes dynamic text before inserting it into HTML. */
export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Accepts only absolute HTTP(S) URLs without credentials or control characters. */
function safeUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const candidate = value.trim();
  if (!candidate || /[\u0000- \u007f\\]/.test(candidate)) return null;
  try {
    const parsed = new URL(candidate);
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function wordmark(): string {
  return `<span style="font-family:Arial,sans-serif;font-size:26px;line-height:32px;font-weight:700;color:#FFFFFF;">Choo<span style="color:${GOLD};">Link</span></span>`;
}

/** Shared ChooLink email layout: navy header with the wordmark, white card, short footer. */
function wrap(bodyHtml: string, preheader = ""): string {
  const support = env.supportEmail ? ` Need help? Contact ${esc(env.supportEmail)}.` : "";
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${esc(env.appName)}</title></head>
<body style="margin:0;padding:0;background:${BACKGROUND};">
<span style="display:none;max-height:0;overflow:hidden;">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BACKGROUND};"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid ${BORDER};border-radius:12px;overflow:hidden;">
    <tr><td style="background:${NAVY};padding:22px 28px;">${wordmark()}</td></tr>
    <tr><td style="padding:28px;font-family:Arial,sans-serif;color:${INK};font-size:15px;line-height:23px;">${bodyHtml}</td></tr>
    <tr><td style="padding:16px 28px;border-top:1px solid ${BORDER};font-family:Arial,sans-serif;color:${MUTED};font-size:12px;line-height:18px;">© ${year} ${esc(env.appName)}.${support}</td></tr>
  </table>
</td></tr></table></body></html>`;
}

function button(label: string, url: string): string {
  return `<p style="margin:24px 0;"><a href="${esc(url)}" style="display:inline-block;background:${GOLD};color:${NAVY};font-weight:700;text-decoration:none;padding:12px 22px;border-radius:8px;">${esc(label)}</a></p>`;
}

/** General notice: a title, a paragraph, an optional button and an optional footer line. Used for most operational emails. */
export function noticeTemplate(p: { subject: string; title: string; intro: string; actionLabel?: string; actionUrl?: string; footer?: string }): Template {
  const url = p.actionUrl ? safeUrl(p.actionUrl) : null;
  const html = wrap(
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:29px;color:${NAVY};">${esc(p.title)}</h1>
     <p style="margin:0;">${esc(p.intro)}</p>
     ${url && p.actionLabel ? button(p.actionLabel, url) : ""}
     ${p.footer ? `<p style="margin:16px 0 0;color:${MUTED};font-size:13px;">${esc(p.footer)}</p>` : ""}`,
    p.intro.slice(0, 90));
  const text = [p.title, "", p.intro, url && p.actionLabel ? `\n${p.actionLabel}: ${url}` : "", p.footer ? `\n${p.footer}` : ""].join("\n");
  return { subject: p.subject, html, text };
}

/** Paragraphs from plain text: blank lines separate paragraphs, single line breaks stay line breaks. Everything is escaped. */
function paragraphs(text: string, style: string): string {
  return text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p style="${style}">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
}

/**
 * A message an administrator wrote: the text is shown exactly as written (escaped, never interpreted as HTML), with an optional button.
 * Promotional mail carries an unsubscribe link; a service message says why it was sent and has none (it cannot be switched off).
 */
export function announcementTemplate(p: { subject: string; body: string; actionLabel?: string; actionUrl?: string; promotional: boolean; unsubscribeUrl?: string }): Template {
  const url = p.actionUrl ? safeUrl(p.actionUrl) : null;
  const unsub = p.promotional ? safeUrl(p.unsubscribeUrl) : null;
  const footer = p.promotional
    ? `You are receiving this because you have a ${esc(env.appName)} account.${unsub ? ` <a href="${esc(unsub)}" style="color:${MUTED};">Unsubscribe from offers and news</a>.` : ""}`
    : `This is a service message about your ${esc(env.appName)} account.`;
  const html = wrap(
    `${paragraphs(p.body, "margin:0 0 14px;")}
     ${url && p.actionLabel ? button(p.actionLabel, url) : ""}
     <p style="margin:18px 0 0;color:${MUTED};font-size:12px;line-height:18px;">${footer}</p>`,
    p.body.replace(/\s+/g, " ").slice(0, 90));
  const text = [p.body.replace(/\r\n?/g, "\n").trim(), url && p.actionLabel ? `\n${p.actionLabel}: ${url}` : "",
    p.promotional ? `\nYou are receiving this because you have a ${env.appName} account.${unsub ? ` Unsubscribe from offers and news: ${unsub}` : ""}` : `\nThis is a service message about your ${env.appName} account.`].join("\n");
  return { subject: p.subject, html, text };
}

/** Invitation for a platform administrator account: set a password through the link. */
export function adminActivationTemplate(p: { firstName: string; activationUrl: string; expiresInHours: number }): Template {
  return noticeTemplate({
    subject: `Your ${env.appName} administrator account`,
    title: `Welcome, ${p.firstName}`,
    intro: `An administrator account was created for you on ${env.appName}. Choose your password to activate it. The link works for ${p.expiresInHours} hours and only once.`,
    actionLabel: "Set my password",
    actionUrl: p.activationUrl,
    footer: "If you did not expect this email, you can ignore it.",
  });
}

export function passwordChangedTemplate(p: { firstName: string }): Template {
  return noticeTemplate({
    subject: `${env.appName}: your password was changed`,
    title: "Your password was changed",
    intro: `Hi ${p.firstName}, the password of your ${env.appName} account was just changed and your other devices were signed out. If this was not you, reset your password now and contact support.`,
  });
}

/** A thank-you from the person whose meal was paid for: a warm card with the message as a big quote and what was eaten. */
export function thankYouTemplate(p: { recipientName: string | null; senderName: string; message: string; vendorName: string; meals: string; orderCode: string; url: string }): Template {
  const url = safeUrl(p.url);
  const html = wrap(
    `<p style="margin:0 0 6px;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:${GOLD};font-weight:700;">A thank-you for you</p>
     <h1 style="margin:0 0 18px;font-size:24px;line-height:31px;color:${NAVY};">${esc(p.senderName)} says thank you 💛</h1>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
       <tr><td style="background:#FFF8E6;border-left:5px solid ${GOLD};border-radius:12px;padding:22px 24px;">
         <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:20px;line-height:30px;color:${NAVY};font-style:italic;">&ldquo;${esc(p.message)}&rdquo;</p>
         <p style="margin:14px 0 0;font-size:14px;color:${MUTED};">&mdash; ${esc(p.senderName)}</p>
       </td></tr>
     </table>
     <p style="margin:20px 0 0;">${p.recipientName ? `${esc(p.recipientName)}, y` : "Y"}ou paid for <strong>${esc(p.meals)}</strong> from <strong>${esc(p.vendorName)}</strong> (order ${esc(p.orderCode)}). Someone ate well today because of you.</p>
     ${url ? button("See your thank-yous", url) : ""}
     <p style="margin:8px 0 0;color:${MUTED};font-size:13px;">Small kindness, big difference. Thank you for being part of ChooLink.</p>`,
    `${p.senderName}: "${p.message.slice(0, 70)}"`);
  const text = [`${p.senderName} says thank you`, "", `"${p.message}"`, `- ${p.senderName}`, "", `You paid for ${p.meals} from ${p.vendorName} (order ${p.orderCode}).`, url ? `\nSee your thank-yous: ${url}` : ""].join("\n");
  return { subject: `💛 ${p.senderName} says thank you for the meal`, html, text };
}
