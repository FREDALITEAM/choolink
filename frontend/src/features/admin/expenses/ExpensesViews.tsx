"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, ExternalLink, ReceiptText } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { fieldClass, Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type {
  AdminExpenseDto,
  ExpenseCategoryDto,
  ExpenseRecordDto,
} from "@/lib/api/types/finance";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatGhs, ghsToPesewas, toMoneyString } from "@/lib/format/money";
import { useAdmin, RequirePermission } from "../AdminContext";
import { adminKeys, useAdminGet, useAdminList } from "../data";
import { AdminPage, ActionDialog, FilterSelect, Filters, useUrlFilters } from "../ui";
import { Permission, hasPermission } from "@/lib/auth/permissions";

const STATUS_OPTIONS = [
  { value: "PENDING", label: "Waiting" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "EXPIRED", label: "Expired" },
  { value: "CANCELLED", label: "Cancelled" },
];
const STATUS_TONE: Record<AdminExpenseDto["status"], "warning" | "success" | "danger" | "neutral"> = {
  PENDING: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  EXPIRED: "neutral",
  CANCELLED: "neutral",
};

const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

function expenseStatus(status: AdminExpenseDto["status"]) {
  return status === "PENDING" ? "Waiting" : status.charAt(0) + status.slice(1).toLowerCase();
}

function expenseAmount(expense: AdminExpenseDto) {
  const amount = expense.amountGhs.startsWith("-") ? expense.amountGhs : `${expense.kind === "REVERSAL" ? "-" : ""}${expense.amountGhs}`;
  return formatGhs(amount);
}

function categorySelectOptions(categories: ExpenseCategoryDto[] | undefined) {
  return (categories ?? [])
    .map((category) => {
      if (typeof category === "string") return { value: category, label: category };
      const value = category.key ?? category.value ?? category.code ?? category.name;
      return value ? { value, label: category.label ?? category.name ?? value } : null;
    })
    .filter((option): option is { value: string; label: string } => option !== null);
}

function expenseHref(id: string) {
  return `/admin/expenses/${encodeURIComponent(id)}`;
}

function ExpenseList() {
  const me = useAdmin();
  const filters = useUrlFilters(["status", "category", "kind", "from", "to", "mine", "awaitingMe"] as const);
  const params = {
    status: filters.values.status,
    category: filters.values.category,
    kind: filters.values.kind,
    from: filters.values.from,
    to: filters.values.to,
    mine: filters.values.mine || undefined,
    awaitingMe: filters.values.awaitingMe || undefined,
    page: filters.page,
  };
  const expenses = useAdminList<AdminExpenseDto>("admin/expenses", params);
  const categories = useAdminGet<ExpenseCategoryDto[]>("admin/expenses/categories");
  const canRecord = hasPermission(me.permissions, Permission.EXPENSES_RECORD);
  const categoryOptions = categorySelectOptions(categories.data);

  return (
    <AdminPage
      title="Expenses"
      description="Recorded expenses and reversals. Pending expenses appear first while they wait for approval."
      actions={canRecord ? <Button asChild><Link href="/admin/expenses/new">Record expense</Link></Button> : undefined}
    >
      <Card className="p-4">
        <Filters>
          <FilterSelect label="Status" value={filters.values.status} onChange={(value) => filters.set({ status: value })} options={STATUS_OPTIONS} />
          <FilterSelect label="Category" value={filters.values.category} onChange={(value) => filters.set({ category: value })} options={categoryOptions} />
          <FilterSelect label="Kind" value={filters.values.kind} onChange={(value) => filters.set({ kind: value })} options={[{ value: "EXPENSE", label: "Expense" }, { value: "REVERSAL", label: "Reversal" }]} />
          <FormField label="From">
            {(field) => <Input {...field} type="date" value={filters.values.from} onChange={(event) => filters.set({ from: event.target.value })} />}
          </FormField>
          <FormField label="To">
            {(field) => <Input {...field} type="date" value={filters.values.to} onChange={(event) => filters.set({ to: event.target.value })} />}
          </FormField>
          <label className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-[13px] font-semibold text-navy">
            <input type="checkbox" checked={filters.values.mine === "true"} onChange={(event) => filters.set({ mine: event.target.checked ? "true" : "" })} className="size-4 accent-navy" />
            Mine
          </label>
          <label className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-[13px] font-semibold text-navy">
            <input type="checkbox" checked={filters.values.awaitingMe === "true"} onChange={(event) => filters.set({ awaitingMe: event.target.checked ? "true" : "" })} className="size-4 accent-navy" />
            Waiting for my vote
          </label>
        </Filters>
      </Card>
      {expenses.isError && !expenses.data ? (
        <ErrorState error={expenses.error} onRetry={() => void expenses.refetch()} retrying={expenses.isFetching} />
      ) : expenses.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true"><Skeleton className="h-24 rounded-xl" /><Skeleton className="h-24 rounded-xl" /></div>
      ) : expenses.data?.data.length ? (
        <>
          <ul className="flex flex-col gap-3">
            {expenses.data.data.map((expense) => (
              <li key={expense.id}>
                <Link href={expenseHref(expense.id) as Route} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none">
                  <Card className="flex flex-col gap-3 p-4 transition-shadow hover:shadow-raised sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words font-bold text-navy">{expense.description}</p>
                        <p className="mt-1 text-[13px] text-ink-muted">
                          {formatDate(expense.incurredOn)} · {expense.categoryLabel ?? expense.category}
                          {expense.supplier ? ` · ${expense.supplier}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <span className={`text-[17px] font-extrabold tabular-nums ${expense.kind === "REVERSAL" ? "text-danger" : "text-navy"}`}>{expenseAmount(expense)}</span>
                        <Badge tone={STATUS_TONE[expense.status]}>{expenseStatus(expense.status)}</Badge>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[12px] text-ink-muted">
                      <span>{expense.kind === "REVERSAL" ? "Reversal" : "Expense"} · Recorded by {expense.recordedBy}</span>
                      {expense.status === "PENDING" ? (
                        <span className="sm:text-right">
                          {expense.approvals.received} of {expense.approvals.needed} approved
                          {expense.approvals.waitingFor.length ? ` · Waiting for ${expense.approvals.waitingFor.join(", ")}` : ""}
                        </span>
                      ) : null}
                    </div>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
          {expenses.data.meta?.totalPages && expenses.data.meta.totalPages > 1 ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-[13px] text-ink-muted">Page {expenses.data.meta.page ?? filters.page} of {expenses.data.meta.totalPages}</p>
              <div className="flex gap-2">
                <Button variant="outline" disabled={filters.page <= 1 || expenses.isFetching} onClick={() => filters.set({ page: filters.page - 1 })}>Previous</Button>
                <Button variant="outline" disabled={filters.page >= expenses.data.meta.totalPages || expenses.isFetching} onClick={() => filters.set({ page: filters.page + 1 })}>Next</Button>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <EmptyState title="No expenses found" description="Try changing the filters, or record an expense when you need to." />
      )}
      {categories.isError ? <ErrorState error={categories.error} onRetry={() => void categories.refetch()} /> : null}
    </AdminPage>
  );
}

function RecordExpense() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const categories = useAdminGet<ExpenseCategoryDto[]>("admin/expenses/categories");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [incurredOn, setIncurredOn] = useState(localToday);
  const [description, setDescription] = useState("");
  const [supplier, setSupplier] = useState("");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExpenseRecordDto | null>(null);
  const [pending, setPending] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const submitLock = useRef(false);

  useEffect(() => {
    return () => {
      if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    };
  }, [receiptPreview]);

  function chooseReceipt(file: File | null) {
    if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    setReceipt(file);
    setReceiptPreview(file ? URL.createObjectURL(file) : null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setDateError(null);
    setReceiptError(null);
    const amountGhs = toMoneyString(amount.trim());
    const cents = ghsToPesewas(amountGhs ?? "");
    if (!amountGhs || cents === null || cents <= 0 || cents > 100_000_000) {
      setError("Enter an amount greater than GH₵0.00 and no more than GH₵1,000,000.00.");
      return;
    }
    if (!category) {
      setError("Choose an expense category.");
      return;
    }
    if (!incurredOn || incurredOn > localToday()) {
      setDateError("Choose a date that is not in the future.");
      return;
    }
    if (description.trim().length < 5 || description.trim().length > 500) {
      setError("Description must be between 5 and 500 characters.");
      return;
    }
    if (submitLock.current) return;
    submitLock.current = true;
    setPending(true);
    try {
      const form = new FormData();
      form.append("amountGhs", amountGhs);
      form.append("category", category);
      form.append("incurredOn", incurredOn);
      form.append("description", description.trim());
      if (supplier.trim()) form.append("supplier", supplier.trim());
      form.append("idempotencyKey", idempotencyKey);
      if (receipt) form.append("receipt", receipt);
      const response = await api.post<ExpenseRecordDto>("admin/expenses", { body: form });
      setResult(response.data);
      await queryClient.invalidateQueries({ queryKey: adminKeys.all });
    } catch (reason) {
      const message = errorMessage(reason);
      if (/receipt|image/i.test(message)) setReceiptError(message);
      else if (/tracking|incurred|date/i.test(message)) setDateError(message);
      else setError(message);
    } finally {
      submitLock.current = false;
      setPending(false);
    }
  }

  if (result) {
    const expiryDays = result.expiresInDays ?? result.approvalExpiresInDays;
    return (
      <AdminPage title="Expense recorded">
        <Card className="flex flex-col gap-4 border-success/20 bg-success-50/50 p-5">
          <h2 className="text-[18px] font-bold text-success-700">
            {result.status === "APPROVED" && result.selfApproved
              ? "Approved automatically because you are the only super administrator"
              : `Expense ${result.replay ? "already recorded" : "recorded"} successfully`}
          </h2>
          {result.status !== "APPROVED" ? (
            <p className="text-[14px] leading-5 text-ink">
              It counts once the other super administrators approve it{expiryDays ? ` (expires in ${expiryDays} days)` : ""}.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => router.push(expenseHref(result.id) as Route)}>View expense</Button>
            <Button variant="outline" onClick={() => router.push("/admin/expenses")}>Back to expenses</Button>
          </div>
        </Card>
      </AdminPage>
    );
  }

  const categoryOptions = categorySelectOptions(categories.data);
  return (
    <AdminPage title="Record an expense" description="Receipts and accurate dates help administrators review each entry.">
      <Link href="/admin/expenses" className="inline-flex w-fit items-center gap-2 text-[14px] font-semibold text-navy hover:underline">
        <ArrowLeft size={16} aria-hidden /> Back to expenses
      </Link>
      {categories.isPending ? <Skeleton className="h-64 rounded-xl" /> : categories.isError ? (
        <ErrorState error={categories.error} onRetry={() => void categories.refetch()} retrying={categories.isFetching} />
      ) : (
        <Card className="p-4 sm:p-6">
          <form onSubmit={(event) => void submit(event)} className="mx-auto flex max-w-2xl flex-col gap-4" noValidate>
            {error ? <FormAlert>{error}</FormAlert> : null}
            <FormField label="Amount" hint="Enter a positive amount up to GH₵1,000,000.00." required>
              {(field) => <MoneyInput {...field} value={amount} onChange={(event) => setAmount(event.target.value)} maxLength={10} />}
            </FormField>
            <FormField label="Category" required>
              {(field) => (
                <select
                  {...field}
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  className={`${fieldClass} h-11`}
                  required
                >
                  <option value="" disabled>Choose a category</option>
                  {categoryOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              )}
            </FormField>
            <FormField label="Date incurred" hint="The API will reject dates before finance tracking started." error={dateError ?? undefined} required>
              {(field) => <Input {...field} type="date" value={incurredOn} max={localToday()} onChange={(event) => { setDateError(null); setIncurredOn(event.target.value); }} />}
            </FormField>
            <FormField label="Description" hint={`${description.length}/500 characters`} required>
              {(field) => <Textarea {...field} value={description} minLength={5} maxLength={500} rows={3} onChange={(event) => setDescription(event.target.value)} />}
            </FormField>
            <FormField label="Supplier" hint="Optional">
              {(field) => <Input {...field} value={supplier} maxLength={200} onChange={(event) => setSupplier(event.target.value)} />}
            </FormField>
            <FormField label="Receipt photo" hint="Optional unless the API requires one for this amount. You can use your camera or choose a photo." error={receiptError ?? undefined}>
              {(field) => (
                <div className="flex flex-col gap-3">
                  <Input {...field} type="file" accept="image/*" className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-2 file:font-semibold file:text-navy" onChange={(event) => { setReceiptError(null); chooseReceipt(event.target.files?.[0] ?? null); }} />
                  {receiptPreview ? (
                    <div className="relative w-fit overflow-hidden rounded-xl border border-line bg-navy-50 p-2">
                      <Image src={receiptPreview} alt="Receipt preview" width={400} height={300} unoptimized className="max-h-64 max-w-full rounded-lg object-contain sm:max-w-sm" />
                      <p className="mt-2 flex items-center gap-2 text-[12px] text-ink-muted"><Camera size={14} aria-hidden />{receipt?.name}</p>
                    </div>
                  ) : <p className="flex items-center gap-2 text-[12px] text-ink-muted"><ReceiptText size={15} aria-hidden />No receipt photo selected.</p>}
                </div>
              )}
            </FormField>
            <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => router.push("/admin/expenses")}>Cancel</Button>
              <Button type="submit" disabled={pending} loading={pending}>Record expense</Button>
            </div>
          </form>
        </Card>
      )}
    </AdminPage>
  );
}

function ExpenseDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const expense = useAdminGet<AdminExpenseDto>(`admin/expenses/${encodeURIComponent(id)}`);
  const me = useAdmin();
  const canRecord = hasPermission(me.permissions, Permission.EXPENSES_RECORD);
  const [voteDialog, setVoteDialog] = useState<"APPROVE" | "REJECT" | null>(null);
  const [cancelDialog, setCancelDialog] = useState(false);
  const [reverseDialog, setReverseDialog] = useState(false);
  const [reversalKey, setReversalKey] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  async function post(path: string, body?: unknown) {
    setActionError(null);
    try {
      await api.post(path, body === undefined ? {} : { body });
      await queryClient.invalidateQueries({ queryKey: adminKeys.all });
      await expense.refetch();
    } catch (reason) {
      if (typeof reason === "object" && reason !== null && "status" in reason && reason.status === 409) {
        setActionError("This expense was already decided, already voted on, or has expired. The latest details have been refreshed.");
        await expense.refetch();
        return;
      }
      setActionError(errorMessage(reason));
      throw reason;
    }
  }

  if (expense.isPending) return <AdminPage title="Expense"><Skeleton className="h-96 rounded-xl" /></AdminPage>;
  if (expense.isError) return <AdminPage title="Expense"><ErrorState error={expense.error} onRetry={() => void expense.refetch()} retrying={expense.isFetching} /></AdminPage>;
  const item = expense.data;
  if (!item) return <EmptyState title="Expense not found" />;

  return (
    <AdminPage title={item.kind === "REVERSAL" ? "Expense reversal" : "Expense"} description={item.description}>
      <Link href="/admin/expenses" className="inline-flex w-fit items-center gap-2 text-[14px] font-semibold text-navy hover:underline"><ArrowLeft size={16} aria-hidden /> All expenses</Link>
      {actionError ? <FormAlert>{actionError}</FormAlert> : null}
      <Card className="flex flex-col gap-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[13px] text-ink-muted">{formatDate(item.incurredOn)} · {item.categoryLabel ?? item.category}{item.supplier ? ` · ${item.supplier}` : ""}</p>
            <p className={`mt-1 text-[26px] font-extrabold tabular-nums ${item.kind === "REVERSAL" ? "text-danger" : "text-navy"}`}>{expenseAmount(item)}</p>
          </div>
          <Badge tone={STATUS_TONE[item.status]}>{expenseStatus(item.status)}</Badge>
        </div>
        <dl className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
          <div><dt className="text-[12px] font-semibold text-ink-muted">Description</dt><dd className="mt-1 text-[14px]">{item.description}</dd></div>
          <div><dt className="text-[12px] font-semibold text-ink-muted">Supplier</dt><dd className="mt-1 text-[14px]">{item.supplier || "—"}</dd></div>
          <div><dt className="text-[12px] font-semibold text-ink-muted">Recorded by</dt><dd className="mt-1 text-[14px]">{item.recordedBy}</dd></div>
          <div><dt className="text-[12px] font-semibold text-ink-muted">Kind</dt><dd className="mt-1 text-[14px]">{item.kind === "REVERSAL" ? "Reversal" : "Expense"}</dd></div>
          {item.reason ? <div className="sm:col-span-2"><dt className="text-[12px] font-semibold text-ink-muted">Correction reason</dt><dd className="mt-1 text-[14px]">{item.reason}</dd></div> : null}
        </dl>
        {item.status === "PENDING" ? (
          <div className="rounded-xl border border-warning/30 bg-warning-50 p-4">
            <p className="text-[14px] font-bold text-navy">{item.approvals.received} of {item.approvals.needed} approvals received</p>
            {item.approvals.waitingFor.length ? <p className="mt-1 text-[13px] text-ink-muted">Waiting for {item.approvals.waitingFor.join(", ")}</p> : null}
          </div>
        ) : null}
        {item.decisionNote ? <p className="rounded-lg bg-navy-50 p-3 text-[13px] text-ink"><span className="font-semibold">Decision note: </span>{item.decisionNote}</p> : null}
        {item.receiptUrl ? (
          <a href={`/api/bff/admin/expenses/${encodeURIComponent(id)}/receipt`} target="_blank" rel="noreferrer" className="flex w-fit items-center gap-2 rounded-lg border border-line px-3 py-2 text-[13px] font-semibold text-navy hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none">
            <ReceiptText size={17} aria-hidden /> View receipt <ExternalLink size={14} aria-hidden />
          </a>
        ) : <p className="text-[13px] text-ink-muted">No receipt photo attached.</p>}
      </Card>

      <Card className="flex flex-col gap-3 p-4 sm:p-5">
        <h2 className="text-[17px] font-bold text-navy">Approval history</h2>
        {item.votes?.length ? (
          <ul className="divide-y divide-line">
            {item.votes.map((vote, index) => (
              <li key={`${vote.name}:${vote.createdAt}:${index}`} className="flex flex-wrap items-start justify-between gap-2 py-3 first:pt-0">
                <div>
                  <p className="text-[14px] font-semibold text-navy">{vote.name}{vote.isYou ? <Badge className="ml-2" tone="gold">You</Badge> : null}</p>
                  <p className="mt-0.5 text-[12px] text-ink-muted">{vote.decision} · {formatDateTime(vote.createdAt)}</p>
                  {vote.note ? <p className="mt-1 text-[13px] text-ink">{vote.note}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-[13px] text-ink-muted">No votes have been recorded.</p>}
      </Card>

      {item.reversalId ? <Link href={expenseHref(item.reversalId) as Route} className="text-[14px] font-semibold text-navy underline decoration-gold underline-offset-2">View reversal</Link> : null}
      <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:flex-wrap">
        {item.canVote ? (
          <>
            <Button onClick={() => setVoteDialog("APPROVE")}>Approve</Button>
            <Button variant="danger" onClick={() => setVoteDialog("REJECT")}>Reject</Button>
          </>
        ) : null}
        {item.canCancel ? <Button variant="outline" onClick={() => setCancelDialog(true)}>Cancel expense</Button> : null}
        {item.canReverse && canRecord ? <Button variant="outline" onClick={() => { setReversalKey(crypto.randomUUID()); setReverseDialog(true); }}>Correct this</Button> : null}
      </div>
      {item.canReverse ? <p className="text-[12px] leading-5 text-ink-muted">Approved expenses are never edited or deleted. A correction is recorded as a reversal and also needs approval.</p> : null}

      <ActionDialog
        open={voteDialog !== null}
        onOpenChange={(open) => { if (!open) setVoteDialog(null); }}
        title={voteDialog === "REJECT" ? "Reject this expense?" : "Approve this expense?"}
        description={voteDialog === "REJECT" ? "A note is required so the recorder understands the decision." : undefined}
        confirmLabel={voteDialog === "REJECT" ? "Reject expense" : "Approve expense"}
        destructive={voteDialog === "REJECT"}
        note={voteDialog === "REJECT" ? { label: "Reason", min: 3, max: 300 } : undefined}
        onConfirm={(note) => post(`admin/expenses/${encodeURIComponent(id)}/vote`, {
          decision: voteDialog,
          ...(note ? { note } : {}),
        })}
      />
      <ActionDialog
        open={cancelDialog}
        onOpenChange={setCancelDialog}
        title="Cancel this pending expense?"
        confirmLabel="Cancel expense"
        destructive
        onConfirm={() => post(`admin/expenses/${encodeURIComponent(id)}/cancel`)}
      />
      <ActionDialog
        open={reverseDialog}
        onOpenChange={setReverseDialog}
        title="Correct this approved expense"
        description="This records a reversal. The original expense remains in the audit history, and the reversal must also be approved."
        confirmLabel="Record reversal"
        note={{ label: "Correction reason", min: 5, max: 400 }}
        onConfirm={(reason) => post(`admin/expenses/${encodeURIComponent(id)}/reverse`, { reason, idempotencyKey: reversalKey })}
      />
    </AdminPage>
  );
}

export function ExpensesView() {
  return <ExpenseList />;
}

export function RecordExpenseView() {
  return <RequirePermission perm={Permission.EXPENSES_RECORD}><RecordExpense /></RequirePermission>;
}

export function ExpenseDetailView({ id }: { id: string }) {
  return <ExpenseDetail id={id} />;
}
