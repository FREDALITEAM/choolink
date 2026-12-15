"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { StatCard } from "@/components/shared/StatCard";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { MoneyInput, PercentInput } from "@/components/ui/MoneyInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { Switch } from "@/components/ui/Switch";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { AdminVendorBalancesDto, AdminVendorDto } from "@/lib/api/types/admin";
import type { StorefrontDto } from "@/lib/api/types/marketplace";
import type { VendorAnalyticsDto } from "@/lib/api/types/vendor";
import type { AdminVendorReliabilityDetailDto } from "@/lib/api/types/review";
import { Permission, hasPermission, type PermissionCode } from "@/lib/auth/permissions";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { dayName, shortTime } from "@/lib/format/hours";
import { formatGhs, toMoneyString } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { useAdmin } from "../AdminContext";
import { useAdminGet, useAdminWrite } from "../data";
import { DEFAULT_PERIOD, PeriodPicker, periodQuery, type PeriodState } from "../PeriodPicker";
import { ActionDialog, AdminPage, DetailList, FormProblem } from "../ui";
import { RecordRepayment } from "./RecordRepayment";
import { PayoutSettlement } from "@/features/vendor/payouts/PayoutsView";
import type { VendorPayoutsDto } from "@/lib/api/types/vendor";

type Decision = "approve" | "request-changes" | "reject" | "suspend" | "reactivate";
type DialogKind =
  | Decision
  | "retry"
  | "commission"
  | "repayment"
  | "order-sms"
  | "payout-approve"
  | "payout-reject"
  | "test-store";

const DECISIONS: Record<
  Decision,
  {
    label: string;
    title: string;
    description: string;
    note: { label: string; min: number };
    destructive?: boolean;
    done: string;
  }
> = {
  approve: {
    label: "Approve",
    title: "Approve this vendor?",
    description:
      "They are told at once. Their payout account is set up with Paystack, and they can sell once it is active.",
    note: { label: "Note to the vendor", min: 0 },
    done: "Vendor approved",
  },
  "request-changes": {
    label: "Request changes",
    title: "Ask for changes",
    description: "The vendor sees your note on their overview and can send the application back.",
    note: { label: "What needs to change", min: 3 },
    done: "Changes requested from the vendor",
  },
  reject: {
    label: "Reject",
    title: "Reject this application?",
    description: "The vendor is told with your note. They cannot sell.",
    note: { label: "Reason", min: 3 },
    destructive: true,
    done: "Application rejected",
  },
  suspend: {
    label: "Suspend",
    title: "Suspend this vendor?",
    description:
      "Customers can't order from them and their promotions stop. Paid orders must still be finished.",
    note: { label: "Reason", min: 3 },
    destructive: true,
    done: "Vendor suspended",
  },
  reactivate: {
    label: "Reactivate",
    title: "Reactivate this vendor?",
    description: "Customers can order from them again once their payout is active.",
    note: { label: "Note", min: 0 },
    done: "Vendor reactivated",
  },
};

const ALLOWED: Record<string, Decision[]> = {
  PENDING_REVIEW: ["approve", "request-changes", "reject"],
  CHANGES_REQUESTED: ["approve", "reject"],
  VERIFIED: ["suspend"],
  SUSPENDED: ["reactivate"],
};

function Menu({ vendor }: { vendor: AdminVendorDto }) {
  const selling = vendor.status === "VERIFIED" && vendor.payout.ready;
  const store = useQuery({
    queryKey: ["admin", "storefront", vendor.slug],
    queryFn: async ({ signal }) =>
      (await api.get<StorefrontDto>(`marketplace/vendors/${vendor.slug}`, { signal })).data,
    enabled: selling,
  });
  if (!selling) {
    return (
      <p className="text-[15px] leading-[22px] text-ink-muted">
        The menu can be previewed here once the store is selling (verified with an active payout).
        The vendor can build it before then.
      </p>
    );
  }
  if (store.isPending) return <Skeleton className="h-24 rounded-xl" />;
  if (store.isError) return <ErrorState error={store.error} onRetry={() => void store.refetch()} />;
  const sections = store.data.menu;
  if (sections.length === 0) return <p className="text-[15px] text-ink-muted">No meals yet.</p>;
  return (
    <div className="flex flex-col gap-3">
      {sections.map((section) => (
        <div key={section.categoryId ?? "other"} className="flex flex-col gap-1">
          <h3 className="text-[15px] font-bold text-navy">{section.categoryName}</h3>
          <ul className="flex flex-col gap-1 text-[15px]">
            {section.meals.map((m) => (
              <li key={m.id} className="flex justify-between gap-3">
                <span>
                  {m.name}
                  {m.isAvailable ? "" : " (sold out)"}
                  {m.images.length === 0 ? " · no photo" : ""}
                </span>
                <span className="tabular-nums">{formatGhs(m.priceGhs)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <Button asChild variant="link" className="w-fit">
        <Link href={`/vendors/${vendor.slug}` as Route}>Open the public storefront</Link>
      </Button>
    </div>
  );
}

function VendorPayouts({ vendorId }: { vendorId: string }) {
  const [period, setPeriod] = useState<PeriodState>(DEFAULT_PERIOD);
  const q = periodQuery(period);
  const data = useAdminGet<VendorPayoutsDto>(
    `admin/vendors/${vendorId}/payouts`,
    q ?? undefined,
    q !== null,
  );
  return (
    <div className="flex flex-col gap-4">
      <PeriodPicker value={period} onChange={setPeriod} />
      {data.isPending ? <Skeleton className="h-48 rounded-xl" /> : null}
      {data.isError ? <ErrorState error={data.error} onRetry={() => void data.refetch()} /> : null}
      {data.data ? (
        <>
          <p className="text-[13px] text-ink-muted">
            As reported by Paystack. Updated {data.data.updatedAt ? formatDateTime(data.data.updatedAt) : "-"}
          </p>
          {data.data.isStale ? (
            <p className="rounded-lg border border-warning/40 bg-warning-50 px-3 py-2 text-[13px] text-navy">
              Showing the last known figures (updated {data.data.updatedAt ? formatDateTime(data.data.updatedAt) : "-"})
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Paid out" value={formatGhs(data.data.totals.paidOutGhs)} />
            <StatCard label="Pending payout" value={formatGhs(data.data.totals.pendingGhs)} />
          </div>
          <ul className="flex flex-col gap-3">
            {[...data.data.pending, ...data.data.failed, ...data.data.paidOut].map((item) => (
              <PayoutSettlement key={item.settlementId} item={item} />
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function Analytics({ vendorId }: { vendorId: string }) {
  const [period, setPeriod] = useState<PeriodState>(DEFAULT_PERIOD);
  const q = periodQuery(period);
  const data = useAdminGet<VendorAnalyticsDto>(
    `admin/analytics/vendors/${vendorId}`,
    q ?? undefined,
    q !== null,
  );
  const m = data.data?.money;
  return (
    <div className="flex flex-col gap-4">
      <PeriodPicker value={period} onChange={setPeriod} />
      {data.isError ? (
        <ErrorState error={data.error} onRetry={() => void data.refetch()} />
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard
            label="Paid orders"
            value={data.data ? String(data.data.orders.total) : undefined}
            loading={!data.data}
          />
          <StatCard label="Gross sales" value={m && formatGhs(m.grossSalesGhs)} loading={!m} />
          <StatCard label="Commission" value={m && formatGhs(m.commissionGhs)} loading={!m} />
          <StatCard label="Refunds" value={m && formatGhs(m.refundsGhs)} loading={!m} />
          <StatCard label="Net earnings" value={m && formatGhs(m.netEarningsGhs)} loading={!m} />
          <StatCard
            label="Owed to ChooLink"
            value={m && formatGhs(m.owedToChooLinkNowGhs)}
            loading={!m}
          />
        </div>
      )}
    </div>
  );
}

function VendorReliability({ vendorId }: { vendorId: string }) {
  const reliability = useAdminGet<AdminVendorReliabilityDetailDto>(
    `admin/vendors/${vendorId}/reliability`,
  );
  if (reliability.isPending) return <Skeleton className="h-48 rounded-xl" />;
  if (reliability.isError) {
    return (
      <ErrorState
        error={reliability.error}
        onRetry={() => void reliability.refetch()}
        retrying={reliability.isFetching}
      />
    );
  }
  const data = reliability.data;
  return (
    <Card className="flex flex-col gap-4 p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] leading-6 font-bold text-navy">Order reliability</h2>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
            Last {data.periodDays} days
          </p>
        </div>
        {data.belowLevel ? <Badge tone="danger">Below level</Badge> : null}
      </div>
      <DetailList
        rows={[
          ["Paid orders", data.paidOrders],
          ["Orders completed", data.completed],
          [
            "Reliability",
            data.enoughOrders && data.reliabilityPercent !== null
              ? `${String(data.reliabilityPercent)}%`
              : `Not measured yet (${data.minOrders} paid orders required)`,
          ],
          ["Alert level", `${String(data.levelPercent)}%`],
          ["Timed out", data.timedOut],
          ["Rejected", data.rejected],
          ["Cancelled by vendor", data.cancelledByVendor],
          [
            "Average accept time",
            data.avgAcceptMinutes === null ? null : `${String(data.avgAcceptMinutes)} min`,
          ],
          [
            "Average preparation time",
            data.avgPrepMinutes === null ? null : `${String(data.avgPrepMinutes)} min`,
          ],
        ]}
      />
      {data.belowLevel ? (
        <p className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[14px] font-semibold text-danger">
          This vendor is below the configured reliability level.
        </p>
      ) : null}
    </Card>
  );
}

function CommissionFields({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <FormField
      label="Commission for this vendor"
      help="Leave empty to use the platform rate. Applies to new orders only."
    >
      {(c) => (
        <div className="max-w-32">
          <PercentInput
            {...c}
            placeholder="e.g. 8"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      )}
    </FormField>
  );
}

export function VendorReview({ id }: { id: string }) {
  const me = useAdmin();
  const can = (p: PermissionCode) => hasPermission(me.permissions, p);
  const query = useAdminGet<AdminVendorDto>(`admin/vendors/${id}`);
  const canViewDebt = can(Permission.PAYMENTS_VIEW);
  const debt = useAdminGet<AdminVendorBalancesDto>(
    "admin/vendor-balances",
    { vendorId: id },
    canViewDebt,
  );
  const write = useAdminWrite();
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [rate, setRate] = useState("");
  const [amount, setAmount] = useState("");
  const [smsBlocked, setSmsBlocked] = useState<boolean | null>(null);

  if (query.isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState headingLevel={1} title="We can't find this vendor" />;
    }
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const v = query.data;
  const manage = can(Permission.VENDORS_MANAGE);
  const decisions = manage ? (ALLOWED[v.status] ?? []) : [];
  const canRetry =
    manage &&
    v.status === "VERIFIED" &&
    v.payout.status !== "ACTIVE" &&
    v.payout.status !== "NOT_SET";
  const canCommission = manage && can(Permission.SETTINGS_MANAGE);
  const canRepay = can(Permission.PAYMENTS_MANAGE);
  const owner = v.members.find((m) => m.role === "OWNER");
  const pending = v.payout.pendingChange ?? null;

  const details = (
    <div className="flex flex-col gap-5">
      {v.reviewNote ? (
        <FormAlert tone="info">
          Last review note{v.reviewedAt ? ` (${formatDate(v.reviewedAt)})` : ""}: {v.reviewNote}
        </FormAlert>
      ) : null}
      <VendorReliability vendorId={v.id} />
      {manage ? (
        <Card className="flex flex-col gap-3 p-4 md:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] leading-6 font-bold text-navy">New-order SMS</h2>
              <p className="mt-1 text-[14px] text-ink-muted">
                {v.orderSms?.blockedByChooLink
                  ? `Blocked by ChooLink${v.orderSms.blockedReason ? `: ${v.orderSms.blockedReason}` : "."}`
                  : v.orderSms?.enabled
                    ? "Enabled for this store."
                    : "Disabled for this store."}
              </p>
            </div>
            <Switch
              checked={v.orderSms?.enabled === true && !v.orderSms.blockedByChooLink}
              disabled={!v.orderSms}
              aria-label="New-order SMS"
              onCheckedChange={(enabled) => {
                if (enabled) {
                  setSmsBlocked(false);
                  setDialog("order-sms");
                } else {
                  setSmsBlocked(true);
                  setDialog("order-sms");
                }
              }}
            />
          </div>
        </Card>
      ) : null}
      {can(Permission.PAYMENTS_MANAGE) ? (
        <Card className="flex items-center justify-between gap-4 p-4 md:p-5">
          <div>
            <h2 className="text-[18px] leading-6 font-bold text-navy">Test store</h2>
            <p className="mt-1 text-[14px] text-ink-muted">
              {v.isTestVendor ? "This store is hidden from payout problem alerts." : "This is a normal store."}
            </p>
          </div>
          <Switch
            checked={v.isTestVendor}
            aria-label="Test store"
            onCheckedChange={(isTest) => {
              if (isTest) setDialog("test-store");
              else {
                void write.mutateAsync({
                  method: "patch",
                  path: `admin/vendors/${v.id}/test-vendor`,
                  body: { isTestVendor: false },
                  fallback: "Store is no longer marked as a test store.",
                });
              }
            }}
          />
        </Card>
      ) : null}
      <Card className="flex flex-col gap-2 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Vendor refund policy</h2>
        {v.refundPolicyAcceptedVersion ? (
          <p className="text-[15px] leading-[22px] text-ink">
            Refund policy: accepted version {v.refundPolicyAcceptedVersion}
            {v.refundPolicyAcceptedAt ? ` on ${formatDateTime(v.refundPolicyAcceptedAt)}` : ""}.
          </p>
        ) : (
          <p className="text-[15px] leading-[22px] font-semibold text-danger">
            Refund policy: Not accepted. The owner must accept a version before approval.
          </p>
        )}
      </Card>
      {canViewDebt ? <Card className="flex flex-col gap-3 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Vendor recovery balance</h2>
        {debt.isPending ? (
          <Skeleton className="h-16 rounded-lg" />
        ) : debt.isError ? (
          <ErrorState
            error={debt.error}
            onRetry={() => void debt.refetch()}
            retrying={debt.isFetching}
          />
        ) : (
          (() => {
            const balance = debt.data.items[0];
            if (!balance)
              return <p className="text-[15px] text-ink-muted">Owes {formatGhs("0")}.</p>;
            return (
              <>
                <p className="text-[20px] font-bold tabular-nums text-navy">
                  Owes {formatGhs(balance.owedGhs)}
                </p>
                {balance.onHold ? (
                  <p className="text-[14px] font-semibold text-danger">
                    Store paused · {balance.holdReason === "LIMIT" ? "debt limit" : "overdue"}
                  </p>
                ) : null}
                <DetailList
                  rows={[
                    ["Owing since", balance.owedSince ? formatDateTime(balance.owedSince) : null],
                    ["Repay by", balance.repayBy ? formatDate(balance.repayBy) : null],
                    ["Last reminder", balance.lastRemindedAt ? formatDateTime(balance.lastRemindedAt) : null],
                  ]}
                />
                {canRepay ? <RecordRepayment balance={balance} /> : null}
              </>
            );
          })()
        )}
      </Card> : null}
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Application</h2>
        <DetailList
          rows={[
            ["Owner (as on Ghana Card)", v.ownerFullName],
            [
              "Ghana Card",
              // the API keeps only the last 4 characters: the last three digits and the check digit
              v.ghanaCardLast4
                ? `GHA-••••••${v.ghanaCardLast4.slice(0, 3)}-${v.ghanaCardLast4.slice(3)}`
                : null,
            ],
            ["Business registration", v.businessRegistrationNumber],
            ["Applied", formatDateTime(v.createdAt)],
            [
              "Store phone",
              <a key="p" className="underline" href={`tel:${v.phone}`}>
                {formatPhone(v.phone)}
              </a>,
            ],
            ["Email", v.email],
            [
              "Owner account",
              owner
                ? `${owner.firstName} ${owner.lastName}${owner.phone ? ` · ${formatPhone(owner.phone)}` : ""}`
                : null,
            ],
            [
              "Staff",
              v.members
                .filter((m) => m.role === "STAFF")
                .map((m) => `${m.firstName} ${m.lastName}`)
                .join(", "),
            ],
          ]}
        />
        {v.description ? (
          <p className="text-[15px] leading-[22px] text-ink">{v.description}</p>
        ) : null}
      </Card>
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Location and service</h2>
        <DetailList
          rows={[
            ["Region", v.location.region],
            ["Town and area", `${v.location.area}, ${v.location.town}`],
            ["Landmark", v.location.landmark],
            ["GhanaPostGPS", v.location.digitalAddress],
            [
              "Service",
              [v.pickupEnabled && "Pickup", v.deliveryEnabled && "Delivery"]
                .filter(Boolean)
                .join(" and "),
            ],
            ["Average preparation", `${v.avgPrepMinutes} minutes`],
            [
              "Hours",
              v.hours.length
                ? v.hours
                    .map(
                      (h) =>
                        `${dayName(h.dayOfWeek)} ${shortTime(h.opensAt)}–${shortTime(h.closesAt)}`,
                    )
                    .join(", ")
                : "Not set",
            ],
            [
              "Delivery zones",
              v.deliveryZones
                .map((z) => `${z.name} (${formatGhs(z.feeGhs)}${z.isActive ? "" : ", off"})`)
                .join(", "),
            ],
          ]}
        />
      </Card>
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[18px] leading-6 font-bold text-navy">Payout</h2>
          <StatusBadge kind="payout" status={v.payout.status} />
        </div>
        <DetailList
          rows={[
            [
              "Method",
              v.payout.method === "MOBILE_MONEY"
                ? "Mobile Money"
                : v.payout.method === "BANK"
                  ? "Bank"
                  : null,
            ],
            ["Provider", v.payout.bankName],
            ["Account", v.payout.accountLast4 ? `•••• ${v.payout.accountLast4}` : null],
            ["Account name", v.payout.accountName],
            ["Paystack subaccount", v.subaccountCode],
            [
              "Commission",
              v.commissionRatePercentOverride === null
                ? "Platform rate"
                : `${v.commissionRatePercentOverride}% (this vendor)`,
            ],
          ]}
        />
        {v.payout.error ? <FormAlert>Paystack: {v.payout.error}</FormAlert> : null}
        {pending ? (
          <div className="flex flex-col gap-3 rounded-xl border border-gold bg-gold-100 p-4" role="status">
            <h3 className="text-[16px] leading-6 font-bold text-navy">New account waiting for your check</h3>
            <DetailList
              rows={[
                ["Method", pending.method === "MOBILE_MONEY" ? "Mobile Money" : "Bank"],
                ["Provider", pending.bankName],
                ["Account", `•••• ${pending.accountLast4}`],
                ["Account name", pending.accountName],
                ["Asked", formatDate(pending.requestedAt)],
              ]}
            />
            <p className="text-[14px] text-ink-muted">
              Payouts keep going to the current account above until this is approved.
            </p>
            {manage ? (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setDialog("payout-approve")}>Approve</Button>
                <Button variant="outline" onClick={() => setDialog("payout-reject")}>
                  Reject
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {canRetry ? (
            <Button variant="outline" onClick={() => setDialog("retry")}>
              Retry payout setup
            </Button>
          ) : null}
          {canCommission ? (
            <Button
              variant="outline"
              onClick={() => {
                setRate(
                  v.commissionRatePercentOverride === null
                    ? ""
                    : String(v.commissionRatePercentOverride),
                );
                setDialog("commission");
              }}
            >
              Change commission
            </Button>
          ) : null}
          {canRepay ? (
            <Button variant="outline" onClick={() => setDialog("repayment")}>
              Record repayment
            </Button>
          ) : null}
        </div>
      </Card>
      <Card className="flex flex-col gap-3 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Menu</h2>
        <Menu vendor={v} />
      </Card>
    </div>
  );

  const ratePercent = rate.trim() === "" ? null : Number(rate);

  return (
    <AdminPage
      title={v.name}
      description={`${v.location.area}, ${v.location.town}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge kind="vendor" status={v.status} />
          <Link
            href={"/admin/vendors" as Route}
            className="text-[15px] font-semibold text-navy hover:underline"
          >
            ← All vendors
          </Link>
        </div>
      }
    >
      {decisions.length > 0 ? (
        <div className="sticky top-16 z-20 flex flex-wrap gap-2 rounded-xl border border-line bg-white/95 p-3 backdrop-blur">
          {decisions.map((d, i) => (
            <Button
              key={d}
              disabled={d === "approve" && !v.refundPolicyAcceptedVersion}
              aria-describedby={
                d === "approve" && !v.refundPolicyAcceptedVersion
                  ? "refund-policy-approval-help"
                  : undefined
              }
              variant={
                i === 0 && d !== "suspend"
                  ? "primary"
                  : DECISIONS[d].destructive
                    ? "danger"
                    : "outline"
              }
              onClick={() => setDialog(d)}
            >
              {DECISIONS[d].label}
            </Button>
          ))}
          {!v.refundPolicyAcceptedVersion ? (
            <p id="refund-policy-approval-help" className="self-center text-[13px] text-danger">
              Approval is disabled until the owner accepts a refund policy version.
            </p>
          ) : null}
        </div>
      ) : null}

      {can(Permission.ANALYTICS_VIEW) || can(Permission.PAYMENTS_VIEW) ? (
        <Tabs
          label="Vendor sections"
          items={[
            { value: "details", label: "Details", content: details },
            ...(can(Permission.ANALYTICS_VIEW)
              ? [{ value: "analytics", label: "Analytics", content: <Analytics vendorId={v.id} /> }]
              : []),
            ...(can(Permission.PAYMENTS_VIEW)
              ? [{ value: "payouts", label: "Payouts", content: <VendorPayouts vendorId={v.id} /> }]
              : []),
          ]}
        />
      ) : (
        details
      )}

      {decisions.map((d) => (
        <ActionDialog
          key={d}
          open={dialog === d}
          onOpenChange={(open) => setDialog(open ? d : null)}
          title={DECISIONS[d].title}
          description={DECISIONS[d].description}
          confirmLabel={DECISIONS[d].label}
          destructive={DECISIONS[d].destructive}
          note={{ ...DECISIONS[d].note, max: 500 }}
          onConfirm={(note) =>
            write.mutateAsync({
              method: "post",
              path: `admin/vendors/${v.id}/${d}`,
              body: note ? { note } : {},
              fallback: DECISIONS[d].done,
            })
          }
        />
      ))}
      <ActionDialog
        open={dialog === "retry"}
        onOpenChange={(open) => setDialog(open ? "retry" : null)}
        title="Retry payout setup?"
        description="ChooLink asks Paystack again to create or update the vendor's payout account."
        confirmLabel="Retry"
        pendingLabel="Asking Paystack…"
        onConfirm={() =>
          write.mutateAsync({
            method: "post",
            path: `admin/vendors/${v.id}/payout/retry`,
            fallback: "Payout setup tried again.",
          })
        }
      />
      <ActionDialog
        open={dialog === "payout-approve"}
        onOpenChange={(open) => setDialog(open ? "payout-approve" : null)}
        title="Approve the new payout account?"
        description={`Call the owner to confirm before approving${owner?.phone ? ` (${formatPhone(owner.phone)})` : ""}. Once approved, all future payouts go to the account ending ${pending?.accountLast4 ?? ""}.`}
        confirmLabel="Approve new account"
        pendingLabel="Approving…"
        note={{ label: "Note (optional)", min: 0, max: 300, placeholder: "e.g. Confirmed by phone with the owner" }}
        onConfirm={(note) =>
          write.mutateAsync({
            method: "post",
            path: `admin/vendors/${v.id}/payout-change`,
            body: { approve: true, note },
            fallback: "Payout change approved.",
          })
        }
      />
      <ActionDialog
        open={dialog === "payout-reject"}
        onOpenChange={(open) => setDialog(open ? "payout-reject" : null)}
        title="Reject the new payout account?"
        description="Payouts keep going to the current account. The owner is told, with your note."
        confirmLabel="Reject change"
        destructive
        note={{ label: "Reason (required)", min: 3, max: 300, placeholder: "Why it was not approved" }}
        onConfirm={(note) =>
          write.mutateAsync({
            method: "post",
            path: `admin/vendors/${v.id}/payout-change`,
            body: { approve: false, note },
            fallback: "Payout change rejected.",
          })
        }
      />
      <ActionDialog
        open={dialog === "order-sms"}
        onOpenChange={(open) => setDialog(open ? "order-sms" : null)}
        title={smsBlocked ? "Turn off order SMS?" : "Turn on order SMS?"}
        description={
          smsBlocked
            ? "New paid orders will no longer be sent to this vendor by SMS. In-app and push alerts stay available."
            : "This vendor can receive SMS for new paid orders, subject to platform SMS settings."
        }
        confirmLabel={smsBlocked ? "Turn off SMS" : "Turn on SMS"}
        destructive={smsBlocked ?? false}
        note={
          smsBlocked
            ? { label: "Reason (required)", min: 3, max: 500, placeholder: "Explain why SMS is being turned off" }
            : undefined
        }
        onConfirm={(reason) =>
          write.mutateAsync({
            method: "patch",
            path: `admin/vendors/${v.id}/order-sms`,
            body: smsBlocked ? { blocked: true, reason } : { blocked: false },
            fallback: smsBlocked ? "Order SMS turned off." : "Order SMS turned on.",
          })
        }
      />
      <ActionDialog
        open={dialog === "test-store"}
        onOpenChange={(open) => setDialog(open ? "test-store" : null)}
        title="Mark this store as a test store?"
        description="Test-store payout problems will be hidden from payout alerts."
        confirmLabel="Mark as test store"
        destructive
        onConfirm={() =>
          write.mutateAsync({
            method: "patch",
            path: `admin/vendors/${v.id}/test-vendor`,
            body: { isTestVendor: true },
            fallback: "Store marked as a test store.",
          })
        }
      />
      <ActionDialog
        open={dialog === "commission"}
        onOpenChange={(open) => setDialog(open ? "commission" : null)}
        title="Commission for this vendor"
        description="Applies to new orders only. Orders already placed keep the rate they were placed with."
        confirmLabel="Save commission"
        onConfirm={async () => {
          if (
            ratePercent !== null &&
            (!/^\d+(\.\d{1,2})?$/.test(rate.trim()) || ratePercent < 0 || ratePercent > 50)
          ) {
            throw new FormProblem("Enter a rate from 0 to 50%, with at most 2 decimals.");
          }
          return write.mutateAsync({
            method: "put",
            path: `admin/vendors/${v.id}/commission`,
            body: { ratePercent },
          });
        }}
      >
        <CommissionFields value={rate} onChange={setRate} />
      </ActionDialog>
      <ActionDialog
        open={dialog === "repayment"}
        onOpenChange={(open) => setDialog(open ? "repayment" : null)}
        title="Record a repayment"
        description="Money the vendor paid back to ChooLink after refunds (for example by Mobile Money)."
        confirmLabel="Record repayment"
        note={{
          label: "How it was paid",
          min: 3,
          max: 300,
          placeholder: "MoMo to ChooLink, ref 12345",
        }}
        onConfirm={async (note) => {
          const amountGhs = toMoneyString(amount);
          if (!amountGhs || Number(amountGhs) <= 0)
            throw new FormProblem("Enter the amount repaid.");
          return write.mutateAsync({
            method: "post",
            path: `admin/vendors/${v.id}/recovery-payments`,
            body: { amountGhs, note },
          });
        }}
      >
        <FormField label="Amount" required>
          {(c) => <MoneyInput {...c} value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </FormField>
      </ActionDialog>
    </AdminPage>
  );
}
