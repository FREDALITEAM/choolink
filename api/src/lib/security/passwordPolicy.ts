import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";

const MIN = 8;
const MAX = 72; // bcrypt ignores anything past 72 bytes
const SPECIAL = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;

/**
 * Throws WEAK_PASSWORD (400) listing every unmet rule.
 *  - "standard" (customers and vendors): at least 8 characters with a letter and a number. ChooLink is a consumer app used on small
 *    phones, so the rule stays easy to type; brute force is stopped by the account lock-out and rate limits instead.
 *  - "strong" (platform administrators): additionally an uppercase letter, a lowercase letter and a special character.
 */
export function assertStrongPassword(password: unknown, field = "password", level: "standard" | "strong" = "standard"): asserts password is string {
  if (typeof password !== "string" || !password) {
    throw Errors.validation([{ field, message: `${field} is required` }]);
  }
  const problems: string[] = [];
  if (password.length < MIN) problems.push(`at least ${MIN} characters`);
  if (Buffer.byteLength(password, "utf8") > MAX) problems.push(`no more than ${MAX} bytes`);
  if (/\s/.test(password)) problems.push("no spaces");
  if (!/\p{L}/u.test(password)) problems.push("a letter");
  if (!/\d/.test(password)) problems.push("a number");
  if (level === "strong") {
    if (!/[a-z]/.test(password)) problems.push("a lowercase letter");
    if (!/[A-Z]/.test(password)) problems.push("an uppercase letter");
    if (!SPECIAL.test(password)) problems.push("a special character");
  }
  if (problems.length) {
    throw appError(ErrorCodes.WEAK_PASSWORD, `Password is too weak. It needs: ${problems.join(", ")}.`, 400, "weak_password",
      [{ field, message: `Password needs: ${problems.join(", ")}` }]);
  }
}
