/**
 * How many SMS parts (what the gateway bills) a text will take. GSM-7 text fits 160 characters in one part (153 per part once it needs
 * more than one); anything outside the GSM alphabet (most emoji, curly quotes, some accents) switches the whole message to UCS-2:
 * 70 characters in one part, 67 per part after that. Characters in the GSM "extension" table (^ { } \ [ ] ~ | €) count twice.
 * This is an estimate for the admin screen and the length limit; the gateway has the final say.
 */
const GSM_BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXTENDED = "^{}\\[~]|€\f";
const BASIC = new Set(GSM_BASIC);
const EXTENDED = new Set(GSM_EXTENDED);

export interface SmsInfo { encoding: "GSM" | "UNICODE"; length: number; segments: number }

export function smsInfo(text: string): SmsInfo {
  let septets = 0;
  let gsm = true;
  for (const ch of text) {
    if (BASIC.has(ch)) septets += 1;
    else if (EXTENDED.has(ch)) septets += 2;
    else { gsm = false; break; }
  }
  if (gsm) return { encoding: "GSM", length: septets, segments: septets === 0 ? 0 : septets <= 160 ? 1 : Math.ceil(septets / 153) };
  const units = text.length; // UTF-16 code units, which is what UCS-2 counts (an emoji is two)
  return { encoding: "UNICODE", length: units, segments: units === 0 ? 0 : units <= 70 ? 1 : Math.ceil(units / 67) };
}

/** Most message parts one broadcast SMS may take (cost and readability). */
export const SMS_MAX_SEGMENTS = 4;
