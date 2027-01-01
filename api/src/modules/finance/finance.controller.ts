import { respond } from "@/lib/http/response";
import { paginationFrom } from "@/lib/http/pagination";
import { Errors } from "@/lib/errors/errors";
import { ghsToPesewas } from "@/lib/money/money";
import { RateRules } from "@/lib/rateLimit/rules";
import { readUploadedFile } from "@/lib/storage/imageUpload";
import { Validator, qs, qsBool } from "@/lib/validation/validator";
import type { AuthedContext } from "@/middleware/routes";
import { EXPENSE_CATEGORIES, ExpenseService, type ExpenseCategory } from "./expense.service";
import { FinanceService } from "./finance.service";

const categories = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c, c])) as Record<ExpenseCategory, ExpenseCategory>;
const KEY = /^[A-Za-z0-9_-]+$/;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const dateQs = (q: URLSearchParams, key: string) => { const v = qs(q, key, 10); if (v && !isDate(v)) throw Errors.validation([{ field: key, message: `${key} must be a date such as 2026-01-31` }]); return v; };

/** The create form is multipart (an optional receipt photo travels with the fields), so its fields arrive as text. */
async function readCreate(ctx: AuthedContext) {
  const form = await ctx.form();
  const fields: Record<string, unknown> = {};
  for (const [k, val] of form.entries()) if (typeof val === "string") fields[k] = val;
  const v = new Validator(fields);
  const amount = v.money("amountGhs", { required: true });
  const category = v.enumValue("category", categories, { required: true });
  const incurredOn = v.string("incurredOn", { required: true, max: 10 });
  if (incurredOn && !isDate(incurredOn)) v.fail("incurredOn", "incurredOn must be a date such as 2026-01-31");
  const description = v.string("description", { required: true, min: 5, max: 500, format: "sentence" });
  const supplier = v.string("supplier", { max: 120, collapse: true });
  const idempotencyKey = v.string("idempotencyKey", { required: true, min: 8, max: 80, pattern: KEY, patternMessage: "idempotencyKey may only contain letters, digits, - and _" });
  v.done();
  const file = form.get("receipt");
  const receipt = file instanceof File && file.size > 0 ? await readUploadedFile(form, "receipt") : undefined;
  return { amountPesewas: ghsToPesewas(amount!), category: category!, incurredOn: incurredOn!, description: description!, supplier, idempotencyKey: idempotencyKey!, receipt };
}

export const FinanceController = {
  async summary(ctx: AuthedContext) { return respond.ok(await FinanceService.summary(ctx.actor), "Finance summary"); },
  async monthly(ctx: AuthedContext) { return respond.ok(await FinanceService.monthly(Number(qs(ctx.query, "months", 3)) || 12), "Months"); },
  async overview(ctx: AuthedContext) { return respond.ok(await FinanceService.overview(ctx.actor, qs(ctx.query, "period", 10)), "Overview"); },

  async categories(..._args: unknown[]) { return respond.ok(EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c.charAt(0) + c.slice(1).toLowerCase() }))); },
  async list(ctx: AuthedContext) {
    const q = ctx.query;
    const r = await ExpenseService.list(ctx.actor, { ...paginationFrom(q), status: qs(q, "status", 12), category: qs(q, "category", 30), kind: qs(q, "kind", 10), from: dateQs(q, "from"), to: dateQs(q, "to"), mine: qsBool(q, "mine"), awaitingMe: qsBool(q, "awaitingMe") });
    return respond.ok(r.items, "Expenses", r.meta);
  },
  async get(ctx: AuthedContext) { return respond.ok(await ExpenseService.get(ctx.actor, ctx.id())); },
  async receipt(ctx: AuthedContext) { return ExpenseService.receipt(ctx.id()); },
  async create(ctx: AuthedContext) {
    ctx.limit(RateRules.EXPENSE_WRITE, ctx.actor.userId);
    const r = await ExpenseService.create(ctx.actor, await readCreate(ctx), ctx.meta);
    return respond.created(r, r.replay ? "This expense was already recorded" : "Expense recorded. It counts once the super administrators approve it.");
  },
  async vote(ctx: AuthedContext) {
    ctx.limit(RateRules.EXPENSE_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const decision = v.enumValue("decision", { APPROVE: "APPROVE", REJECT: "REJECT" } as const, { required: true });
    const note = v.string("note", { max: 300, collapse: true });
    v.done();
    return respond.updated(await ExpenseService.vote(ctx.actor, ctx.id(), decision!, note, ctx.meta), "Vote recorded");
  },
  async cancel(ctx: AuthedContext) {
    ctx.limit(RateRules.EXPENSE_WRITE, ctx.actor.userId);
    return respond.updated(await ExpenseService.cancel(ctx.actor, ctx.id(), ctx.meta), "Expense cancelled");
  },
  async reverse(ctx: AuthedContext) {
    ctx.limit(RateRules.EXPENSE_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const reason = v.string("reason", { required: true, min: 5, max: 400, format: "sentence" });
    const idempotencyKey = v.string("idempotencyKey", { required: true, min: 8, max: 80, pattern: KEY, patternMessage: "idempotencyKey may only contain letters, digits, - and _" });
    v.done();
    const r = await ExpenseService.reverse(ctx.actor, ctx.id(), reason!, idempotencyKey!, ctx.meta);
    return respond.created(r, "Reversal recorded. It counts once the super administrators approve it.");
  },
};
