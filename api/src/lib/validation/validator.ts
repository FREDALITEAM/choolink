import type { ErrorDetail } from "@/lib/errors/customAppError";
import { Errors } from "@/lib/errors/errors";
import { parseGhanaPhone, phoneProblemMessage } from "@/lib/phone/ghanaPhone";
import { formatText, type TextFormat } from "@/lib/text/textFormat";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const E164_RE = /^\+[1-9]\d{7,14}$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

type Base = { required?: boolean; nullable?: boolean };
/** `format` capitalises the text automatically (see lib/text/textFormat.ts). Every format except "sentence" also collapses repeated spaces. */
export type StringOpts = Base & { min?: number; max?: number; collapse?: boolean; format?: TextFormat; pattern?: RegExp; patternMessage?: string };
export type NumberOpts = Base & { min?: number; max?: number };
type Out<O extends Base, T> = O extends { required: true } ? T : O extends { nullable: true } ? T | null | undefined : T | undefined;

/**
 * Small dependency-free request validator. Collects every field error and throws one
 * VALIDATION_FAILED error (HTTP 400) with `details: [{ field, message }]` from `done()`.
 * Unknown keys in the input are ignored, so callers can never mass-assign fields.
 *
 *   const v = new Validator(body);
 *   const name = v.string("name", { required: true, min: 3, max: 200 });   // string
 *   const town = v.string("town", { max: 100, nullable: true });            // string | null | undefined
 *   v.done();
 */
/** Zero-width, bidi-override and BOM characters. */
const INVISIBLE_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
/** C0/C1 controls except tab and newline (newlines in single-line fields are folded to spaces next). */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

export class Validator {
  constructor(
    private readonly input: Record<string, unknown>,
    private readonly prefix = "",
    private readonly errors: ErrorDetail[] = []
  ) {}

  /** Validator for a nested object field; its errors are reported as "parent.child" on this validator. */
  nested(key: string): Validator {
    const value = this.input[key];
    if (value === undefined || value === null || typeof value !== "object" || Array.isArray(value)) {
      this.fail(key, `${key} is required and must be an object`);
      return new Validator({}, "", []); // detached: no cascade of "required" errors for each sub-field
    }
    return new Validator(value as Record<string, unknown>, `${this.prefix}${key}.`, this.errors);
  }

  /** True when the key was sent (even as null). */
  has(key: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.input, key) && this.input[key] !== undefined;
  }
  /** The raw value as sent (for custom checks). */
  raw(key: string): unknown { return this.input[key]; }

  /** Finite number (decimals allowed) within [min, max]. */
  number<O extends NumberOpts>(key: string, o: O = {} as O): Out<O, number> {
    const p = this.pre(key, o);
    if (p.skip) return p.value as never;
    if (typeof p.value !== "number" || !Number.isFinite(p.value)) { this.fail(key, `${key} must be a number`); return undefined as never; }
    if (o.min !== undefined && p.value < o.min) this.fail(key, `${key} must be at least ${o.min}`);
    if (o.max !== undefined && p.value > o.max) this.fail(key, `${key} must be at most ${o.max}`);
    return p.value as never;
  }

  fail(field: string, message: string): void { this.errors.push({ field: `${this.prefix}${field}`, message }); }
  get ok(): boolean { return this.errors.length === 0; }

  done(): void {
    if (this.errors.length) throw Errors.validation(this.errors);
  }

  /** Shared preamble: returns { skip, value } where skip means "nothing more to validate". */
  private pre(key: string, o: Base): { skip: boolean; value: unknown } {
    const value = this.input[key];
    if (value === undefined) {
      if (o.required) this.fail(key, `${key} is required`);
      return { skip: true, value: undefined };
    }
    if (value === null) {
      if (o.nullable) return { skip: true, value: null };
      this.fail(key, o.required ? `${key} is required` : `${key} must not be null`);
      return { skip: true, value: undefined };
    }
    return { skip: false, value };
  }

  string<O extends StringOpts>(key: string, o: O = {} as O): Out<O, string> {
    const p = this.pre(key, o);
    if (p.skip) return p.value as never;
    if (typeof p.value !== "string") { this.fail(key, `${key} must be a string`); return undefined as never; }
    let s = p.value;
    // Text people read (names, areas, messages): no invisible or control characters (they end up in SMS and CSV exports).
    // Raw strings (passwords, tokens) are never touched.
    if (o.collapse || o.format) s = s.replace(INVISIBLE_CHARS, "").replace(CONTROL_CHARS, "");
    s = s.trim();
    if (o.collapse || (o.format && o.format !== "sentence")) s = s.replace(/\s+/g, " ");
    if (o.format && s !== "") s = formatText(s, o.format);
    if (s === "") {
      if (o.required) { this.fail(key, `${key} is required`); return undefined as never; }
      return (o.nullable ? null : undefined) as never;
    }
    if (o.min !== undefined && s.length < o.min) this.fail(key, `${key} must be at least ${o.min} characters`);
    if (o.max !== undefined && s.length > o.max) this.fail(key, `${key} must be at most ${o.max} characters`);
    if (o.pattern && !o.pattern.test(s)) this.fail(key, o.patternMessage ?? `${key} has an invalid format`);
    return s as never;
  }

  email<O extends Base>(key: string, o: O = {} as O): Out<O, string> {
    const s = this.string(key, { ...o, max: 254 } as StringOpts) as string | null | undefined;
    if (typeof s !== "string") return s as never;
    const e = s.toLowerCase();
    if (!EMAIL_RE.test(e)) { this.fail(key, `${key} must be a valid email address`); return undefined as never; }
    return e as never;
  }

  /** Ghana numbers only: 241234567, 0241234567, 233241234567 or +233241234567 (spaces and hyphens allowed). Returns the canonical +233XXXXXXXXX; letters and other countries are refused. */
  phone<O extends Base>(key: string, o: O = {} as O): Out<O, string> {
    const s = this.string(key, { ...o, max: 20 } as StringOpts) as string | null | undefined;
    if (typeof s !== "string") return s as never;
    const p = parseGhanaPhone(s);
    if (!p.ok) { this.fail(key, phoneProblemMessage(key, p.problem)); return undefined as never; }
    return p.e164 as never;
  }

  uuid<O extends Base>(key: string, o: O = {} as O): Out<O, string> {
    const p = this.pre(key, o);
    if (p.skip) return p.value as never;
    if (!isUuid(p.value)) { this.fail(key, `${key} must be a valid UUID`); return undefined as never; }
    return p.value as never;
  }

  uuidArray(key: string, o: { required?: boolean; min?: number; max?: number } = {}): string[] | undefined {
    const p = this.pre(key, { required: o.required });
    if (p.skip) return undefined;
    if (!Array.isArray(p.value)) { this.fail(key, `${key} must be an array of UUIDs`); return undefined; }
    if (o.min !== undefined && p.value.length < o.min) this.fail(key, `${key} must contain at least ${o.min} item(s)`);
    if (o.max !== undefined && p.value.length > o.max) this.fail(key, `${key} must contain at most ${o.max} items`);
    if (!p.value.every(isUuid)) { this.fail(key, `${key} must contain only valid UUIDs`); return undefined; }
    return Array.from(new Set(p.value as string[]));
  }

  /** Array of strings that each match `pattern`; duplicates removed. */
  stringArray(key: string, o: { required?: boolean; max?: number; pattern?: RegExp } = {}): string[] | undefined {
    const p = this.pre(key, { required: o.required });
    if (p.skip) return undefined;
    const arr = p.value;
    if (!Array.isArray(arr) || arr.length > (o.max ?? 100) || !arr.every((x) => typeof x === "string" && (!o.pattern || o.pattern.test(x)))) {
      this.fail(key, `${key} must be an array of valid strings (max ${o.max ?? 100})`);
      return undefined;
    }
    return [...new Set(arr as string[])];
  }

  enumValue<const E extends Record<string, string>, O extends Base>(key: string, enumObj: E, o: O = {} as O): Out<O, E[keyof E]> {
    const p = this.pre(key, o);
    if (p.skip) return p.value as never;
    const allowed = Object.values(enumObj);
    if (typeof p.value !== "string" || !allowed.includes(p.value)) {
      this.fail(key, `${key} must be one of: ${allowed.join(", ")}`);
      return undefined as never;
    }
    return p.value as never;
  }

  boolean<O extends Base>(key: string, o: O = {} as O): Out<O, boolean> {
    const p = this.pre(key, o);
    if (p.skip) return p.value as never;
    if (typeof p.value !== "boolean") { this.fail(key, `${key} must be true or false`); return undefined as never; }
    return p.value as never;
  }

  int<O extends NumberOpts>(key: string, o: O = {} as O): Out<O, number> {
    const p = this.pre(key, o);
    if (p.skip) return p.value as never;
    if (typeof p.value !== "number" || !Number.isInteger(p.value)) { this.fail(key, `${key} must be a whole number`); return undefined as never; }
    if (o.min !== undefined && p.value < o.min) this.fail(key, `${key} must be at least ${o.min}`);
    if (o.max !== undefined && p.value > o.max) this.fail(key, `${key} must be at most ${o.max}`);
    return p.value as never;
  }

  /** ISO-8601 date-time with an explicit offset or Z (e.g. 2026-11-02T08:00:00Z). Returns a Date. */
  dateTime<O extends Base>(key: string, o: O = {} as O): Out<O, Date> {
    const p = this.pre(key, o);
    if (p.skip) return p.value as never;
    if (typeof p.value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(p.value)) {
      this.fail(key, `${key} must be an ISO-8601 date-time with timezone, e.g. 2026-11-02T08:00:00Z`);
      return undefined as never;
    }
    const d = new Date(p.value);
    if (Number.isNaN(d.getTime())) { this.fail(key, `${key} is not a valid date-time`); return undefined as never; }
    return d as never;
  }

  /** Calendar date YYYY-MM-DD, returned as the same string (PostgreSQL `date`). */
  dateOnly<O extends Base>(key: string, o: O = {} as O): Out<O, string> {
    const p = this.pre(key, o);
    if (p.skip) return p.value as never;
    if (typeof p.value !== "string" || !DATE_ONLY_RE.test(p.value) || Number.isNaN(Date.parse(`${p.value}T00:00:00Z`))
        || new Date(`${p.value}T00:00:00Z`).toISOString().slice(0, 10) !== p.value) {
      this.fail(key, `${key} must be a calendar date in YYYY-MM-DD format`);
      return undefined as never;
    }
    return p.value as never;
  }

  /** Money amount as a decimal string with at most 2 decimals, e.g. "150.00". */
  money<O extends Base>(key: string, o: O = {} as O): Out<O, string> {
    const p = this.pre(key, o);
    if (p.skip) return p.value as never;
    const raw = typeof p.value === "number" ? String(p.value) : p.value;
    if (typeof raw !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(raw.trim())) {
      this.fail(key, `${key} must be a non-negative amount with at most 2 decimal places`);
      return undefined as never;
    }
    return Number(raw).toFixed(2) as never;
  }
}

/** Reads a query-string value as a trimmed string (undefined when absent/empty). */
export function qs(q: URLSearchParams, key: string, max = 200): string | undefined {
  const v = q.get(key)?.trim();
  return v ? v.slice(0, max) : undefined;
}
export function qsEnum<const E extends Record<string, string>>(q: URLSearchParams, key: string, enumObj: E): E[keyof E] | undefined {
  const v = qs(q, key);
  if (v === undefined) return undefined;
  if (!Object.values(enumObj).includes(v)) {
    throw Errors.validation([{ field: key, message: `${key} must be one of: ${Object.values(enumObj).join(", ")}` }]);
  }
  return v as E[keyof E];
}
export function qsUuid(q: URLSearchParams, key: string): string | undefined {
  const v = qs(q, key);
  if (v === undefined) return undefined;
  if (!isUuid(v)) throw Errors.validation([{ field: key, message: `${key} must be a valid UUID` }]);
  return v;
}
export function qsBool(q: URLSearchParams, key: string): boolean | undefined {
  const v = qs(q, key)?.toLowerCase();
  if (v === undefined) return undefined;
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  throw Errors.validation([{ field: key, message: `${key} must be true or false` }]);
}
export function qsDateTime(q: URLSearchParams, key: string): Date | undefined {
  const v = qs(q, key);
  if (v === undefined) return undefined;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw Errors.validation([{ field: key, message: `${key} must be a valid ISO-8601 date or date-time` }]);
  return d;
}
