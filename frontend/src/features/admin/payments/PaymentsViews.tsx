"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import type { Column } from "@/components/ui/DataTable";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { FormField } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import type {
  AdminPaymentDto,
  AdminRefundDto,
  AdminVendorBalanceItemDto,
  AdminVendorBalancesDto,
} from "@/lib/api/types/admin";
import { Permission, hasPermission } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format/dates";
import { formatDate } from "@/lib/format/dates";
import { formatGhs, ghsToPesewas, toMoneyString } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { RecordRepayment } from "@/features/admin/vendors/RecordRepayment";
import { useAdmin } from "../AdminContext";
import { useAdminGet, useAdminList, useAdminWrite } from "../data";
import { ActionDialog, AdminPage, AdminTable, FilterSelect, Filters, FormProblem, useUrlFilters } from "../ui";

const orderLink = (orderId: string, code: string | null) => (
  <Link className="font-semibold text-navy underline" href={`/admin/orders/${orderId}` as Route}>
    {code ?? "Open order"}
  </Link>
);

/* ------------------------------------------------------------- payments */

export function PaymentsList() {
  const me = useAdmin();
  const manage = hasPermission(me.permissions, Permission.PAYMENTS_MANAGE);
  const write = useAdminWrite();
  const { values, page, set } = useUrlFilters([
    "status",
    "needsReview",
    "orderId",
    "vendorId",
  ] as const);
  const query = useAdminList<AdminPaymentDto>("admin/payments", {
    status: values.status,
    needsReview: values.needsReview === "true" ? true : undefined,
    orderId: values.orderId,
    vendorId: values.vendorId || undefined,
    page,
  });
  const [review, setReview] = useState<AdminPaymentDto | null>(null);
  const [verifying, setVerifying] = useState<string | null>(null);

  async function verify(p: AdminPaymentDto) {
    setVerifying(p.reference);
    try {
      await write.mutateAsync({
        method: "post",
        path: `admin/payments/${p.reference}/verify`,
        fallback: "Checked with Paystack.",
      });
    } catch (error) {
      toast.error(error);
    } finally {
      setVerifying(null);
    }
  }

  const columns: Column<AdminPaymentDto>[] = [
    {
      key: "ref",
      header: "Payment",
      cell: (p) => (
        <span className="flex flex-col">
          <span className="font-semibold break-all text-navy">{p.reference}</span>
          <span className="text-[13px] text-ink-muted">
            {formatDateTime(p.createdAt)} · {p.payerKind.toLowerCase().replace(/_/g, " ")}
            {p.payerName ? ` · ${p.payerName}` : ""}
          </span>
        </span>
      ),
    },
    { key: "order", header: "Order", cell: (p) => orderLink(p.orderId, p.orderCode) },
    {
      key: "status",
      header: "Status",
      cell: (p) => <StatusBadge kind="payment" status={p.status} />,
    },
    {
      key: "amount",
      header: "Amount",
      cell: (p) => formatGhs(p.orderAmountGhs ?? p.amountGhs),
      align: "right",
    },
    {
      key: "split",
      header: "Commission / vendor",
      cell: (p) => `${formatGhs(p.commissionGhs)} / ${formatGhs(p.vendorShareGhs)}`,
      hideOnMobile: true,
    },
    {
      key: "flags",
      header: "Review",
      cell: (p) =>
        p.needsReview ? (
          <span className="text-[13px] font-semibold text-danger">
            Needs review{p.isDuplicate ? " · duplicate" : ""}
            {p.reviewNote ? ` · ${p.reviewNote}` : ""}
          </span>
        ) : p.isDuplicate ? (
          "Duplicate (refunded)"
        ) : (
          (p.reviewNote ?? "—")
        ),
    },
    ...(manage
      ? [
          {
            key: "actions",
            header: "Actions",
            cell: (p: AdminPaymentDto) => (
              <span className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  loading={verifying === p.reference}
                  loadingLabel="Checking…"
                  onClick={() => void verify(p)}
                >
                  Verify with Paystack
                </Button>
                {p.needsReview ? (
                  <Button size="sm" variant="secondary" onClick={() => setReview(p)}>
                    Clear review
                  </Button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <AdminPage
      title="Payments"
      description="Every payment attempt, with ChooLink's commission and the vendor's share."
    >
      <Filters>
        <FilterSelect
          label="Status"
          value={values.status}
          options={["PENDING", "PAID", "FAILED", "ABANDONED"].map((s) => ({
            value: s,
            label: s.charAt(0) + s.slice(1).toLowerCase(),
          }))}
          onChange={(status) => set({ status })}
        />
        <label className="flex h-11 items-center gap-3 text-[15px] font-semibold text-navy">
          <Switch
            checked={values.needsReview === "true"}
            onCheckedChange={(on) => set({ needsReview: on ? "true" : "" })}
            aria-label="Only payments needing review"
          />
          <span aria-hidden>Needs review only</span>
        </label>
        {values.orderId || values.vendorId ? (
          <Button variant="link" onClick={() => set({ orderId: "", vendorId: "" })}>
            Show all payments
          </Button>
        ) : null}
      </Filters>
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(p) => p.id}
        caption="Payments"
        emptyTitle={values.needsReview ? "Nothing needs review" : "No payments match"}
        onPage={(p) => set({ page: p })}
      />
      <ActionDialog
        open={review !== null}
        onOpenChange={(open) => !open && setReview(null)}
        title="Mark this payment as reviewed"
        description={
          review
            ? `${review.reference} · ${formatGhs(review.orderAmountGhs ?? review.amountGhs)}`
            : undefined
        }
        confirmLabel="Mark reviewed"
        note={{ label: "What you checked", min: 5, max: 300 }}
        onConfirm={(note) =>
          write.mutateAsync({
            method: "post",
            path: `admin/payments/${review?.reference}/clear-review`,
            body: { note },
          })
        }
      />
    </AdminPage>
  );
}

/* -------------------------------------------------------------- refunds */

const REFUND_TABS = [
  { value: "attention", label: "Needs attention" },
  { value: "approval", label: "To approve" },
  { value: "dueSoon", label: "Due soon" },
  { value: "late", label: "Late" },
  { value: "failed", label: "Failed" },
  { value: "completed", label: "Completed" },
  { value: "all", label: "All" },
] as const;

export function RefundsList() {
  const me = useAdmin();
  const manage = hasPermission(me.permissions, Permission.PAYMENTS_MANAGE);
  const write = useAdminWrite();
  const { values, page, set } = useUrlFilters(
    ["status", "open", "overdue", "dueSoon", "orderId", "all"] as const,
  );
  const activeTab = values.all === "true"
    ? "all"
    : values.dueSoon === "true"
      ? "dueSoon"
    : values.open === "true"
    ? "attention"
    : values.overdue === "true"
      ? "late"
      : values.status === "PENDING_APPROVAL"
        ? "approval"
        : values.status === "NEEDS_ATTENTION"
          ? "failed"
          : values.status === "COMPLETED"
            ? "completed"
            : values.orderId
              ? "all"
              : "attention";
  const query = useAdminList<AdminRefundDto>("admin/refunds", {
    status: values.status,
    open:
      values.open === "true" ||
      (!values.status &&
        !values.overdue &&
        !values.dueSoon &&
        !values.orderId &&
        values.all !== "true")
        ? true
        : undefined,
    overdue: values.overdue === "true" ? true : undefined,
    dueSoon: values.dueSoon === "true" ? true : undefined,
    orderId: values.orderId,
    page,
  });
  const [approve, setApprove] = useState<AdminRefundDto | null>(null);

  const columns: Column<AdminRefundDto>[] = [
    {
      key: "order",
      header: "Order",
      cell: (r) => orderLink(r.orderId, r.orderCode),
    },
    {
      key: "vendor",
      header: "Vendor",
      cell: (r) => r.vendorName ?? "—",
    },
    { key: "amount", header: "Amount", cell: (r) => formatGhs(r.amountGhs), align: "right" },
    {
      key: "reason",
      header: "Reason",
      cell: (r) => r.reason,
      hideOnMobile: true,
    },
    {
      key: "status",
      header: "Status",
      cell: (r) => <StatusBadge kind="refund" status={r.status} />,
    },
    {
      key: "due",
      header: "Due",
      cell: (r) => (
        <span className="flex flex-col items-start gap-1">
          <span>{formatDate(r.dueBy)}</span>
          {r.overdue ? <Badge tone="danger">Late</Badge> : null}
        </span>
      ),
    },
    { key: "created", header: "Created", cell: (r) => formatDateTime(r.createdAt) },
    {
      key: "actions",
      header: "Actions",
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-2">
          <Link
            href={`/admin/refunds/${r.id}` as Route}
            className="text-[13px] font-semibold text-navy underline"
          >
            View
          </Link>
          {manage && r.status === "PENDING_APPROVAL" ? (
            <Button size="sm" disabled={write.isPending} onClick={() => setApprove(r)}>
              Approve
            </Button>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <AdminPage title="Refunds" description="Track promised refund dates and handle refunds waiting for action.">
      <Filters>
        {values.orderId ? (
          <Button variant="link" onClick={() => set({ orderId: "" })}>
            Show all refunds
          </Button>
        ) : null}
      </Filters>
      <div role="tablist" aria-label="Refund queues" className="flex gap-1 overflow-x-auto border-b border-line">
        {REFUND_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.value}
            className={`min-h-11 shrink-0 border-b-2 px-3 text-[14px] font-semibold ${
              activeTab === tab.value
                ? "border-gold text-navy"
                : "border-transparent text-ink-muted hover:text-navy"
            }`}
            onClick={() => {
              const filters = {
                attention: { open: "true", overdue: "", dueSoon: "", status: "", orderId: "", all: "" },
                approval: { open: "", overdue: "", dueSoon: "", status: "PENDING_APPROVAL", orderId: "", all: "" },
                dueSoon: { open: "", overdue: "", dueSoon: "true", status: "", orderId: "", all: "" },
                late: { open: "", overdue: "true", dueSoon: "", status: "", orderId: "", all: "" },
                failed: { open: "", overdue: "", dueSoon: "", status: "NEEDS_ATTENTION", orderId: "", all: "" },
                completed: { open: "", overdue: "", dueSoon: "", status: "COMPLETED", orderId: "", all: "" },
                all: { open: "", overdue: "", dueSoon: "", status: "", orderId: "", all: "true" },
              } as const;
              set({ ...filters[tab.value], page: 1 });
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(r) => r.id}
        caption="Refunds"
        emptyTitle={
          activeTab === "attention" ? "No refund needs attention" : "No refunds match"
        }
        onPage={(p) => set({ page: p })}
      />
      <ActionDialog
        open={approve !== null}
        onOpenChange={(open) => !open && setApprove(null)}
        title="Approve this refund?"
        description={
          approve
            ? `Send ${formatGhs(approve.amountGhs)} back to the payer through Paystack?`
            : undefined
        }
        confirmLabel="Approve refund"
        pendingLabel="Approving…"
        onConfirm={() =>
          write.mutateAsync({ method: "post", path: `admin/refunds/${approve?.id}/approve` })
        }
      />
    </AdminPage>
  );
}

/* ------------------------------------------------------------- balances */

function WaiveDebt({ balance }: { balance: AdminVendorBalanceItemDto }) {
  const write = useAdminWrite();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>Waive debt</Button>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title="Waive vendor debt?"
        description="This cancels money the vendor owes ChooLink. It is not a repayment."
        confirmLabel="Waive debt"
        destructive
        note={{ label: "Reason", min: 5, max: 300, placeholder: "Why this debt is being cancelled" }}
        onConfirm={async (reason) => {
          const trimmed = amount.trim();
          const body: { reason: string; amountGhs?: string } = { reason: reason ?? "" };
          if (trimmed) {
            const amountGhs = toMoneyString(trimmed);
            const pesewas = amountGhs ? ghsToPesewas(amountGhs) : null;
            const maxPesewas = ghsToPesewas(balance.owedGhs);
            if (!amountGhs || pesewas === null || pesewas <= 0) throw new FormProblem("Enter an amount above GH₵0.00.");
            if (maxPesewas === null || pesewas > maxPesewas) throw new FormProblem(`The amount cannot exceed ${formatGhs(balance.owedGhs)}.`);
            body.amountGhs = amountGhs;
          }
          await write.mutateAsync({
            method: "post",
            path: `admin/vendors/${balance.vendorId}/waive-debt`,
            body,
            fallback: "Debt waived.",
          });
          setAmount("");
        }}
      >
        <FormField
          label="Amount (optional)"
          help={`Empty waives all of it. Maximum ${formatGhs(balance.owedGhs)}.`}
        >
          {(control) => (
            <MoneyInput
              {...control}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </FormField>
      </ActionDialog>
    </>
  );
}

export function BalancesView() {
  const me = useAdmin();
  const { values, set } = useUrlFilters(["onHold", "overdue", "vendorId"] as const);
  const query = useAdminGet<AdminVendorBalancesDto>(
    "admin/vendor-balances",
    {
      onHold: values.onHold === "true" ? true : undefined,
      overdue: values.overdue === "true" ? true : undefined,
      vendorId: values.vendorId,
    },
  );
  const canRecord = hasPermission(me.permissions, Permission.PAYMENTS_MANAGE);
  const activeTab = values.onHold === "true" ? "paused" : values.overdue === "true" ? "overdue" : "all";

  function phoneLink(phone: string | null) {
    return phone ? (
      <a className="font-semibold text-navy underline" href={`tel:${phone}`}>
        {formatPhone(phone)}
      </a>
    ) : (
      "—"
    );
  }

  function row(balance: AdminVendorBalanceItemDto) {
    return (
      <li key={balance.vendorId} className="grid gap-3 p-4 lg:grid-cols-[1.2fr_1.1fr_.8fr_.8fr_.8fr_1fr_1fr_auto] lg:items-center">
        <span className="flex flex-col gap-1">
          <Link href={`/admin/vendors/${balance.vendorId}` as Route} className="font-semibold text-navy underline">
            {balance.vendorName}
          </Link>
          <span className="text-[13px]">{phoneLink(balance.vendorPhone)}</span>
        </span>
        <span className="flex flex-col gap-1 text-[14px]">
          <span>{balance.ownerName ?? "Owner"}</span>
          {phoneLink(balance.ownerPhone)}
        </span>
        <span className="font-semibold tabular-nums">{formatGhs(balance.owedGhs)}</span>
        <span className="text-[14px]">{balance.owedSince ? formatDate(balance.owedSince) : "—"}</span>
        <span className={balance.overdue ? "font-semibold text-danger" : "text-ink"}>
          {balance.repayBy ? formatDate(balance.repayBy) : "—"}
        </span>
        <span>
          {balance.onHold ? (
            <Badge tone="danger">Paused · {balance.holdReason === "LIMIT" ? "limit" : "overdue"}</Badge>
          ) : (
            <Badge tone="neutral">Active</Badge>
          )}
        </span>
        <span className="text-[14px]">{balance.lastRemindedAt ? formatDateTime(balance.lastRemindedAt) : "—"}</span>
        {canRecord && (ghsToPesewas(balance.owedGhs) ?? 0) > 0 ? (
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <RecordRepayment balance={balance} />
            <WaiveDebt balance={balance} />
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <AdminPage
      title="Vendors who owe"
      description="Track balances created when refunds are due after a vendor has already been paid."
    >
      {query.isPending ? (
        <Skeleton className="h-40 rounded-xl" />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <>
          <Card className="flex flex-col gap-1 p-4 md:p-5">
            <h2 className="text-[13px] font-bold tracking-wide text-ink-muted uppercase">Total owed</h2>
            <p className="text-[30px] leading-9 font-extrabold tabular-nums text-navy">
              {formatGhs(query.data.totalOwedGhs)}
            </p>
            <p className="text-[13px] text-ink-muted">
              {query.data.limitGhs && Number(query.data.limitGhs) > 0
                ? `Pause limit ${formatGhs(query.data.limitGhs)}`
                : "No pause limit"}{" "}
              · repay within {query.data.repayDays} days
            </p>
          </Card>
          <div role="tablist" aria-label="Vendor balance filters" className="flex gap-1 overflow-x-auto border-b border-line">
            {([
              { value: "all", label: "All" },
              { value: "paused", label: "Paused" },
              { value: "overdue", label: "Overdue" },
            ] as const).map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.value}
                className={`min-h-11 shrink-0 border-b-2 px-3 text-[14px] font-semibold ${
                  activeTab === tab.value
                    ? "border-gold text-navy"
                    : "border-transparent text-ink-muted hover:text-navy"
                }`}
                onClick={() =>
                  set({
                    onHold: tab.value === "paused" ? "true" : "",
                    overdue: tab.value === "overdue" ? "true" : "",
                    page: 1,
                  })
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
          {query.data.items.length === 0 ? (
            <EmptyState title={activeTab === "all" ? "No vendor balances" : "No vendors match"} />
          ) : (
            <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-white">
              <li aria-hidden className="hidden px-4 py-3 text-[12px] font-bold text-ink-muted lg:grid lg:grid-cols-[1.2fr_1.1fr_.8fr_.8fr_.8fr_1fr_1fr_auto]">
                <span>Vendor and phone</span><span>Owner and phone</span><span>Owed</span><span>Owing since</span><span>Repay by</span><span>Store</span><span>Last reminded</span><span />
              </li>
              {query.data.items.map(row)}
            </ul>
          )}
        </>
      )}
    </AdminPage>
  );
}
