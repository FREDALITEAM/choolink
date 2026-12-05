"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import type { AdminRefundDetailDto } from "@/lib/api/types/admin";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { Permission, hasPermission } from "@/lib/auth/permissions";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatGhs } from "@/lib/format/money";
import { useAdmin } from "../AdminContext";
import { useAdminGet, useAdminWrite } from "../data";
import { ActionDialog, AdminPage, DetailList } from "../ui";

type DialogKind = "approve" | "retry" | "manual";

export function RefundDetail({ id }: { id: string }) {
  const me = useAdmin();
  const canManage = hasPermission(me.permissions, Permission.PAYMENTS_MANAGE);
  const query = useAdminGet<AdminRefundDetailDto>(`admin/refunds/${id}`);
  const write = useAdminWrite();
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (query.isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404)
      return <EmptyState headingLevel={1} title="We can't find this refund" />;
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }

  const refund = query.data;
  const actions: { kind: DialogKind; label: string; enabled: boolean }[] = [
    { kind: "approve", label: "Approve", enabled: refund.canApprove },
    { kind: "retry", label: "Retry", enabled: refund.canRetry },
    { kind: "manual", label: "Record manual refund", enabled: refund.canRecordManual },
  ];

  async function act(note: string | null) {
    if (!dialog) return;
    setActionError(null);
    const path = `admin/refunds/${id}/${dialog === "manual" ? "completed-manually" : dialog}`;
    try {
      await write.mutateAsync({
        method: "post",
        path,
        ...(dialog === "manual" ? { body: { note } } : {}),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await query.refetch();
        setActionError(errorMessage(error));
      }
      throw error;
    }
  }

  return (
    <AdminPage
      title={`Refund · ${refund.orderCode ?? refund.id}`}
      description="Refund details and action history."
      actions={
        <Button asChild variant="outline">
          <Link href={"/admin/refunds" as Route}>All refunds</Link>
        </Button>
      }
    >
      {actionError ? <FormAlert tone="error">{actionError}</FormAlert> : null}
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-[20px] font-bold text-navy">{formatGhs(refund.amountGhs)}</h2>
            <p className="text-[14px] text-ink-muted">{refund.reason}</p>
          </div>
          <StatusBadge kind="refund" status={refund.status} />
        </div>
        {refund.overdue ? (
          <p className="font-semibold text-danger">This refund is past its promised due date.</p>
        ) : null}
        {canManage && actions.some((action) => action.enabled) ? (
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            {actions
              .filter((action) => action.enabled)
              .map((action) => (
                <Button
                  key={action.kind}
                  variant={action.kind === "manual" ? "secondary" : "primary"}
                  disabled={write.isPending}
                  onClick={() => {
                    setActionError(null);
                    setDialog(action.kind);
                  }}
                >
                  {action.label}
                </Button>
              ))}
          </div>
        ) : null}
      </Card>

      <Card className="p-4 md:p-5">
        <h2 className="mb-3 text-[18px] font-bold text-navy">Refund details</h2>
        <DetailList
          rows={[
            [
              "Order",
              <Link
                key="order"
                href={`/admin/orders/${refund.orderId}` as Route}
                className="font-semibold text-navy underline"
              >
                {refund.orderCode ?? "Open order"}
              </Link>,
            ],
            ["Vendor", refund.vendorName],
            ["Order status", refund.orderStatus],
            ["Payment mode", refund.paymentMode],
            ["Due by", `${formatDate(refund.dueBy)}${refund.overdue ? " · Late" : ""}`],
            ["Created", formatDateTime(refund.createdAt)],
            [
              "Payment amount",
              formatGhs(refund.payment.orderAmountGhs ?? refund.payment.amountGhs),
            ],
            ["Payment reference", refund.payment.reference],
            ["Payment channel", refund.payment.channel],
            ["Paid at", refund.payment.paidAt ? formatDateTime(refund.payment.paidAt) : null],
            ["Payer", refund.payment.payer.name],
            ["Payer phone", refund.payment.payer.phone],
            ["Payer email", refund.payment.payer.email],
            ["Payer type", refund.payment.payer.kind],
            ["Approved by", refund.approvedByName],
            ["Approved at", refund.approvedAt ? formatDateTime(refund.approvedAt) : null],
            ["Last error", refund.lastError],
          ]}
        />
      </Card>

      <Card className="flex flex-col gap-3 p-4 md:p-5">
        <h2 className="text-[18px] font-bold text-navy">Status timeline</h2>
        <ol className="flex flex-col gap-3 border-l-2 border-line pl-4">
          <li>
            <span className="font-semibold text-navy">Refund created</span>
            <span className="block text-[13px] text-ink-muted">{formatDateTime(refund.createdAt)}</span>
          </li>
          {refund.approvedAt ? (
            <li>
              <span className="font-semibold text-navy">Approved</span>
              <span className="block text-[13px] text-ink-muted">{formatDateTime(refund.approvedAt)}</span>
            </li>
          ) : null}
          <li>
            <span className="font-semibold text-navy">{refund.status.replace(/_/g, " ")}</span>
            {refund.completedAt ? (
              <span className="block text-[13px] text-ink-muted">
                {formatDateTime(refund.completedAt)}
              </span>
            ) : null}
          </li>
        </ol>
      </Card>

      <ActionDialog
        open={dialog === "approve"}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Approve this refund?"
        description={`Send ${formatGhs(refund.amountGhs)} back to the payer through Paystack?`}
        confirmLabel="Approve refund"
        pendingLabel="Approving…"
        onConfirm={act}
      />
      <ActionDialog
        open={dialog === "retry"}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Retry this refund?"
        description="ChooLink will send the refund to Paystack again."
        confirmLabel="Retry refund"
        pendingLabel="Sending…"
        onConfirm={act}
      />
      <ActionDialog
        open={dialog === "manual"}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Record a manual refund"
        description="For money returned outside Paystack, such as Mobile Money or a bank transfer."
        confirmLabel="Record as completed"
        pendingLabel="Recording…"
        note={{
          label: "How the money was returned",
          min: 10,
          max: 250,
          placeholder: "MoMo transfer reference and date",
        }}
        onConfirm={act}
      />
    </AdminPage>
  );
}
