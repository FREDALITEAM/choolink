"use client";

import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useSetting } from "@/lib/config/ConfigProvider";
import type { VendorDebtBalanceDto } from "@/lib/api/types/vendor";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatGhs, ghsToPesewas } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { useVendor } from "../VendorContext";
import { useVendorBalance } from "../hooks";

function historyText(entry: VendorDebtBalanceDto["history"][number]) {
  if (entry.type === "CHARGED")
    return `Charged for order ${entry.orderCode ?? "—"}`;
  if (entry.type === "TAKEN_FROM_PAYMENT") return "Taken from a payment";
  if (entry.type === "WAIVED") return "ChooLink cancelled this";
  return "You repaid";
}

export function VendorBalanceView() {
  const { active } = useVendor();
  const balance = useVendorBalance(active.id, active.role === "OWNER");
  const supportPhone = useSetting<string | null>("support.contact_phone", null);
  const supportEmail = useSetting<string | null>("support.contact_email", null);

  if (active.role !== "OWNER") {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <EmptyState
          headingLevel={1}
          title="Ask the store owner"
          description="Only the store owner can view the balance and repayment history."
        />
      </div>
    );
  }
  if (balance.isPending) return <Skeleton className="mx-auto h-80 w-full max-w-3xl rounded-xl" />;
  if (balance.isError)
    return (
      <div className="mx-auto w-full max-w-3xl">
        <ErrorState
          error={balance.error}
          onRetry={() => void balance.refetch()}
          retrying={balance.isFetching}
        />
      </div>
    );

  const data = balance.data;
  const owedPesewas = ghsToPesewas(data.owedGhs);
  const owed = owedPesewas !== null && owedPesewas > 0;
  const instructions = data.repayInstructions?.trim();
  const support = [supportPhone && formatPhone(supportPhone), supportEmail].filter(Boolean).join(" · ");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-[26px] leading-8 font-extrabold text-navy">What you owe</h1>
        <p className="text-[15px] leading-[22px] text-ink-muted">
          This is money still owed to ChooLink after refund deductions.
        </p>
      </header>
      <Card className={`flex flex-col gap-3 p-5 md:p-7 ${data.onHold ? "border-danger/40 bg-danger-50" : "border-gold/40 bg-gold-100/30"}`}>
        <p className="text-[13px] font-bold tracking-wide text-ink-muted uppercase">Balance owed</p>
        <p className="text-[36px] leading-10 font-extrabold tabular-nums text-navy">
          {formatGhs(data.owedGhs)}
        </p>
        {owed && data.repayBy ? (
          <p className={`text-[15px] font-semibold ${data.overdue ? "text-danger" : "text-ink"}`}>
            Repay by {formatDate(data.repayBy)}
          </p>
        ) : null}
        {data.onHold ? (
          <p className="text-[14px] font-semibold text-danger">
            Your store is paused{data.holdReason === "LIMIT" ? " because it reached the debt limit" : " because the repayment is overdue"}.
          </p>
        ) : null}
        {!owed ? <p className="text-[15px] text-ink-muted">You have no outstanding balance.</p> : null}
      </Card>

      <Card className="flex flex-col gap-2 p-4 md:p-5">
        <h2 className="text-[17px] font-bold text-navy">How to repay</h2>
        <p className="text-[15px] leading-[22px] text-ink">
          {instructions || (
            <>
              Contact ChooLink support
              {support ? `: ${support}` : "."}
            </>
          )}
        </p>
      </Card>

      <section aria-labelledby="balance-history" className="flex flex-col gap-3">
        <h2 id="balance-history" className="text-[18px] leading-6 font-bold text-navy">
          Balance history
        </h2>
        {data.history.length === 0 ? (
          <EmptyState title="No balance history yet" />
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-white">
            {data.history.map((entry, index) => (
              <li key={`${entry.at}:${entry.type}:${index}`} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="font-semibold text-navy">{historyText(entry)}</span>
                  {entry.note ? <span className="text-[13px] text-ink-muted">{entry.note}</span> : null}
                  <time className="text-[13px] text-ink-muted" dateTime={entry.at}>
                    {formatDateTime(entry.at)}
                  </time>
                </span>
                <span className="shrink-0 font-bold tabular-nums text-navy">
                  {formatGhs(entry.amountGhs)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
