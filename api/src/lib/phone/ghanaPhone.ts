/**
 * The one place that decides what a valid phone number is on ChooLink. The platform is Ghana-only, so a phone number is
 * +233 followed by exactly nine digits. Everything stored, compared or sent to the SMS gateway uses the canonical form
 * "+233241234567" (13 characters); "+233 24 123 4567" is only how a screen shows it (see formatGhanaPhone).
 *
 * Accepted ways of typing or pasting the same number: 241234567, 0241234567, 233241234567, +233241234567, and any of
 * those with spaces, hyphens, dots or brackets between the digits.
 */
export const GHANA_PHONE_MAX_LENGTH = 20;

export type PhoneProblem = "invalid_characters" | "wrong_country" | "wrong_length" | "invalid_number";
export type ParsedPhone = { ok: true; e164: string; national: string } | { ok: false; problem: PhoneProblem };

export function parseGhanaPhone(raw: string): ParsedPhone {
  const text = raw.trim();
  if (text.length === 0 || text.length > GHANA_PHONE_MAX_LENGTH) return { ok: false, problem: "wrong_length" };
  // Only digits, a single leading "+" and the separators people paste with. Letters and everything else are refused, never stripped.
  if (/[^\d\s+\-().]/.test(text)) return { ok: false, problem: "invalid_characters" };
  const s = text.replace(/[\s\-().]/g, "");
  if (s.indexOf("+") > 0 || s.lastIndexOf("+") > 0) return { ok: false, problem: "invalid_characters" };

  let national: string;
  if (s.startsWith("+")) {
    if (!s.startsWith("+233")) return { ok: false, problem: "wrong_country" };
    national = s.slice(4);
  } else if (s.startsWith("00")) {
    return { ok: false, problem: "wrong_country" };
  } else if (s.startsWith("233") && s.length === 12) {
    national = s.slice(3);
  } else if (s.startsWith("0")) {
    if (s.length !== 10) return { ok: false, problem: "wrong_length" };
    national = s.slice(1);
  } else {
    national = s;
  }
  if (!/^\d{9}$/.test(national)) return { ok: false, problem: "wrong_length" };
  // Ghana numbers start 2 (mobile), 3 (landline) or 5 (mobile) after the 0.
  if (!/^[235]/.test(national)) return { ok: false, problem: "invalid_number" };
  return { ok: true, e164: `+233${national}`, national };
}

/** The message shown for a refused number; `label` is the field name. */
export function phoneProblemMessage(label: string, problem: PhoneProblem): string {
  switch (problem) {
    case "invalid_characters": return `${label} may contain only digits (spaces, hyphens and a leading + are allowed)`;
    case "wrong_country": return `${label} must be a Ghana number (+233)`;
    case "wrong_length": return `${label} must have exactly 9 digits after +233 (for example 0241234567 or +233241234567)`;
    case "invalid_number": return `${label} is not a valid Ghana phone number`;
  }
}

/** Canonical +233XXXXXXXXX, or null when the text is not a valid Ghana number. */
export function normalizeGhanaPhone(raw: string): string | null {
  const p = parseGhanaPhone(raw);
  return p.ok ? p.e164 : null;
}

/** "+233241234567" -> "+233 24 123 4567" (display only; never store this). Anything that is not canonical is returned as it is. */
export function formatGhanaPhone(e164: string): string {
  const m = /^\+233(\d{2})(\d{3})(\d{4})$/.exec(e164);
  return m ? `+233 ${m[1]} ${m[2]} ${m[3]}` : e164;
}
