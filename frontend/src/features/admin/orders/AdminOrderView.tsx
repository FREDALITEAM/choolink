"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { OrderTimeline } from "@/components/shared/OrderTimeline";
import { OrderNumber } from "@/components/shared/OrderNumber";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { ApiError } from "@/lib/api/errors";
import type { AdminOrderDto } from "@/lib/api/types/admin";
import { Permission, hasPermission } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format/dates";
import { formatGhs, pesewasToGhs, toMoneyString } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { useAdmin } from "../AdminContext";
import { useAdminGet, useAdminWrite } from "../data";
import { ActionDialog, AdminPage, DetailList, FormProblem } from "../ui";

const FINAL = ["COMPLETED", "REJECTED", "CANCELLED", "EXPIRED"];
const COMPLETABLE = ["READY", "OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED"];
const MODE = { SELF: "The customer", PAY_FOR_ME: "Pay for Me", COMMUNITY: "Community" } as const;

// handover_method values written by order.service.ts
const METHODS: Record<string, string> = {
  CODE: "Vendor, with the collection code",
  RIDER_LINK: "Delivery guy, from his link",
  VENDOR_CONFIRMED: "Vendor (marked delivered)",
  CUSTOMER_CONFIRMED: "Buyer (confirmed received)",
  ADMIN_OVERRIDE: "ChooLink support",
};
const completedBy = (o: AdminOrderDto) =>
  o.handoverMethod
    ? (METHODS[o.handoverMethod] ?? o.handoverMethod)
    : o.handoverVerifiedAt
      ? "Confirmed"
      : null;

export function AdminOrderView({ id }: { id: string }) {
  const me = useAdmin();
  const query = useAdminGet<AdminOrderDto>(`admin/orders/${id}`);
  const write = useAdminWrite();
  const [dialog, setDialog] = useState<"cancel" | "complete" | "reset" | null>(null);
  const [amount, setAmount] = useState("");

  if (query.isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState headingLevel={1} title="We can't find this order" />;
    }
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const o = query.data;
  const manage = hasPermission(me.permissions, Permission.ORDERS_MANAGE);
  const canCancel = manage && !FINAL.includes(o.status);
  const canComplete = manage && COMPLETABLE.includes(o.status);
  const canReset = manage && o.handoverAttempts > 0 && !o.handoverVerifiedAt;
  const d = o.delivery;

  return (
    <AdminPage
      title="Order details"
      description={`${o.vendor.name} · placed ${formatDateTime(o.timestamps.createdAt)}`}
      actions={
        <Link
          href={"/admin/orders" as Route}
          className="text-[15px] font-semibold text-navy hover:underline"
        >
          ← All orders
        </Link>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <OrderNumber
          orderNumber={o.orderNumber}
          orderNumberDate={o.orderNumberDate}
          reference={o.code}
          size="md"
        />
        <StatusBadge
          kind="order"
          status={o.status}
          timedOut={o.timedOut === true}
          statusLabel={o.statusLabel}
        />
        <StatusBadge kind="orderPayment" status={o.paymentStatus} />
        {o.handoverLocked ? (
          <span className="text-[15px] font-semibold text-danger">Collection locked</span>
        ) : null}
      </div>

      {canCancel || canComplete || canReset ? (
        <div className="flex flex-wrap gap-2 rounded-xl border border-line bg-white p-3">
          {canReset ? (
            <Button variant="outline" onClick={() => setDialog("reset")}>
              Reset code attempts
            </Button>
          ) : null}
          {canComplete ? (
            <Button variant="outline" onClick={() => setDialog("complete")}>
              Mark complete
            </Button>
          ) : null}
          {canCancel ? (
            <Button variant="danger" onClick={() => setDialog("cancel")}>
              Cancel and refund
            </Button>
          ) : null}
        </div>
      ) : null}

      {o.cancellationRequest ? (
        <FormAlert tone="info">
          The customer asked to cancel on {formatDateTime(o.cancellationRequest.requestedAt)}
          {o.cancellationRequest.reason ? `: ${o.cancellationRequest.reason}` : "."}
        </FormAlert>
      ) : null}
      {o.rejectionReason || o.cancellationReason ? (
        <FormAlert tone="info">
          {o.status === "REJECTED" && o.timedOut === true
            ? "The vendor did not accept this order in time."
            : o.rejectionReason
              ? `Rejected: ${o.rejectionReason}`
              : `Cancelled${o.cancelledBy ? ` by ${o.cancelledBy.toLowerCase()}` : ""}: ${o.cancellationReason}`}
        </FormAlert>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="flex flex-col gap-4 p-4 md:p-5">
          <h2 className="text-[18px] leading-6 font-bold text-navy">People</h2>
          <DetailList
            rows={[
              ["Recipient", o.recipientName],
              [
                "Recipient phone",
                <a key="p" className="underline" href={`tel:${o.recipientPhone}`}>
                  {formatPhone(o.recipientPhone)}
                </a>,
              ],
              [
                "Customer account",
                o.customerUserId ? (
                  <Link
                    key="c"
                    className="underline"
                    href={`/admin/users/${o.customerUserId}` as Route}
                  >
                    Open customer
                  </Link>
                ) : null,
              ],
              [
                "Vendor",
                <Link key="v" className="underline" href={`/admin/vendors/${o.vendor.id}` as Route}>
                  {o.vendor.name}
                </Link>,
              ],
              ["Paid by", MODE[o.paymentMode]],
              ["Customer note", o.customerNote],
            ]}
          />
        </Card>
        <Card className="flex flex-col gap-4 p-4 md:p-5">
          <h2 className="text-[18px] leading-6 font-bold text-navy">
            {o.fulfilment === "DELIVERY" ? "Delivery" : "Pickup"}
          </h2>
          <DetailList
            rows={
              d
                ? [
                    ["Zone", d.zone],
                    ["Area", [d.area, d.town].filter(Boolean).join(", ")],
                    ["Landmark", d.landmark],
                    ["Directions", d.directions],
                    [
                      "Delivery guy",
                      [
                        d.deliveryGuyName,
                        d.deliveryGuyPhone ? formatPhone(d.deliveryGuyPhone) : null,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    ],
                    [
                      "Failed attempts",
                      d.attempts
                        ? `${d.attempts}${d.lastAttemptNote ? ` · ${d.lastAttemptNote}` : ""}`
                        : "0",
                    ],
                    ["Completed by", completedBy(o)],
                  ]
                : [
                    ["Wrong code attempts", String(o.handoverAttempts)],
                    ["Completed by", completedBy(o)],
                  ]
            }
          />
        </Card>
      </div>

      <Card className="flex flex-col gap-3 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Items</h2>
        <ul className="flex flex-col gap-2 text-[15px]">
          {o.items.map((line, i) => (
            <li key={`${line.mealId}-${i}`} className="flex justify-between gap-3">
              <span>
                {line.quantity} × {line.mealName}
                {line.extras.length ? (
                  <span className="text-ink-muted">
                    {" "}
                    + {line.extras.map((e) => `${e.quantity} × ${e.displayName}`).join(", ")}
                  </span>
                ) : null}
              </span>
              <span className="tabular-nums">{formatGhs(line.lineTotalGhs)}</span>
            </li>
          ))}
        </ul>
        <DetailList
          rows={[
            ["Food", formatGhs(o.itemsSubtotalGhs)],
            ["Delivery fee", formatGhs(o.deliveryFeeGhs)],
            ["Total", formatGhs(o.totalGhs)],
            ["Commission", `${formatGhs(o.commissionGhs)} (${o.commissionRatePercent}%)`],
            ["Vendor earnings", formatGhs(o.vendorEarningsGhs)],
          ]}
        />
      </Card>

      <Card className="flex flex-col gap-3 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Payments</h2>
        {o.payments.length === 0 ? (
          <p className="text-[15px] text-ink-muted">No payment attempts.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-[15px]">
            {o.payments.map((p) => (
              <li
                key={p.reference}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="flex flex-col">
                  <Link
                    className="font-semibold text-navy underline"
                    href={`/admin/payments?orderId=${o.id}` as Route}
                  >
                    {p.reference}
                  </Link>
                  <span className="text-[13px] text-ink-muted">
                    {p.payer_kind.toLowerCase().replace(/_/g, " ")}
                    {p.payer_name ? ` · ${p.payer_name}` : ""} · {formatDateTime(p.created_at)}
                    {p.is_duplicate ? " · duplicate" : ""}
                    {p.needs_review ? " · needs review" : ""}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{formatGhs(pesewasToGhs(p.amount_pesewas))}</span>
                  <StatusBadge kind="payment" status={p.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="flex flex-col gap-3 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Refunds</h2>
        {o.refunds.length === 0 ? (
          <p className="text-[15px] text-ink-muted">No refunds.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-[15px]">
            {o.refunds.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex flex-col">
                  <span>{r.reason}</span>
                  <span className="text-[13px] text-ink-muted">
                    {formatDateTime(r.createdAt)} · by {r.initiatedBy.toLowerCase()}
                    {r.lastError ? ` · ${r.lastError}` : ""}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{formatGhs(r.amountGhs)}</span>
                  <StatusBadge kind="refund" status={r.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-4 md:p-5">
        <h2 className="mb-3 text-[18px] leading-6 font-bold text-navy">Timeline</h2>
        <OrderTimeline
          events={o.timeline}
          timedOut={o.timedOut === true}
          statusLabel={o.statusLabel}
        />
      </Card>

      <ActionDialog
        open={dialog === "cancel"}
        onOpenChange={(open) => setDialog(open ? "cancel" : null)}
        title={`Cancel order ${o.code}?`}
        description={
          o.paymentStatus === "UNPAID"
            ? "Nothing has been paid, so nothing is refunded. The customer and vendor are told."
            : "The payer is refunded (in full unless you enter a smaller amount). The customer and vendor are told."
        }
        confirmLabel="Cancel and refund"
        pendingLabel="Cancelling…"
        destructive
        typedConfirmation={o.code}
        note={{ label: "Reason (shown to the customer and vendor)", min: 3, max: 300 }}
        onConfirm={async (reason) => {
          const refundAmountGhs = amount.trim() ? toMoneyString(amount) : undefined;
          if (amount.trim() && !refundAmountGhs)
            throw new FormProblem("Enter the refund amount like 25.00, or leave it empty.");
          return write.mutateAsync({
            method: "post",
            path: `admin/orders/${o.id}/cancel`,
            body: { reason, ...(refundAmountGhs ? { refundAmountGhs } : {}) },
          });
        }}
      >
        {o.paymentStatus !== "UNPAID" ? (
          <FormField
            label="Refund amount"
            hint="(optional)"
            help={`Leave empty to refund the full ${formatGhs(o.totalGhs)}.`}
          >
            {(c) => (
              <MoneyInput {...c} value={amount} onChange={(e) => setAmount(e.target.value)} />
            )}
          </FormField>
        ) : null}
      </ActionDialog>
      <ActionDialog
        open={dialog === "complete"}
        onOpenChange={(open) => setDialog(open ? "complete" : null)}
        title="Mark this order complete?"
        description="Use this to settle a dispute, for example when the customer received the food but the code could not be entered."
        confirmLabel="Mark complete"
        note={{ label: "What happened", min: 10, max: 300 }}
        onConfirm={(note) =>
          write.mutateAsync({
            method: "post",
            path: `admin/orders/${o.id}/complete`,
            body: { note },
          })
        }
      />
      <ActionDialog
        open={dialog === "reset"}
        onOpenChange={(open) => setDialog(open ? "reset" : null)}
        title="Reset the collection code attempts?"
        description="The vendor can enter the customer's collection code again. Do this only after confirming who is collecting."
        confirmLabel="Reset attempts"
        onConfirm={() =>
          write.mutateAsync({ method: "post", path: `admin/orders/${o.id}/reset-handover` })
        }
      />
    </AdminPage>
  );
}
