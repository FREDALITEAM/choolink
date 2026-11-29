export type PhoneProblem =
  "invalid_characters" | "wrong_country" | "wrong_length" | "invalid_number";
export type ParsedPhone =
  { ok: true; e164: string; national: string } | { ok: false; problem: PhoneProblem };

export const GHANA_PHONE_MAX_LENGTH = 20;

/** Keeps the editable part of a Ghana phone field to its nine national digits. */
export function normalizeGhanaPhoneInput(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("233") && digits.length >= 12) digits = digits.slice(3);
  else if (digits.startsWith("0") && digits.length >= 10) digits = digits.slice(1);
  return digits.slice(0, 9);
}

/** Mirrors parseGhanaPhone() in the backend's lib/phone/ghanaPhone.ts, so the form agrees with the server. */
export function parseGhanaPhone(raw: string): ParsedPhone {
  const text = raw.trim();
  if (text.length === 0 || text.length > GHANA_PHONE_MAX_LENGTH)
    return { ok: false, problem: "wrong_length" };
  if (/[^\d\s+\-().]/.test(text)) return { ok: false, problem: "invalid_characters" };
  const s = text.replace(/[\s\-().]/g, "");
  if (s.indexOf("+") > 0 || s.lastIndexOf("+") > 0)
    return { ok: false, problem: "invalid_characters" };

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
  if (!/^[235]/.test(national)) return { ok: false, problem: "invalid_number" };
  return { ok: true, e164: `+233${national}`, national };
}

export function phoneProblemMessage(problem: PhoneProblem): string {
  switch (problem) {
    case "invalid_characters":
      return "Use digits only after +233.";
    case "wrong_country":
      return "Enter a Ghana number (+233).";
    case "wrong_length":
      return "Enter all 9 digits after +233.";
    case "invalid_number":
      return "That isn't a valid Ghana phone number.";
  }
}

/** "+233241234567" -> "024 123 4567". Anything that is not a canonical Ghana number is returned as it is. */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const match = /^\+233(\d{2})(\d{3})(\d{4})$/.exec(e164);
  return match ? `0${match[1]} ${match[2]} ${match[3]}` : e164;
}
