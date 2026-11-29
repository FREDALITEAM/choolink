"use client";

import type { RefundDto } from "@/lib/api/types/order";
import { useSetting } from "@/lib/config/ConfigProvider";
import { formatGhs } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { Card } from "@/components/ui/Card";

const promisedDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(date));

function Progress({ status }: { status: RefundDto["status"] }) {
  const steps = [
    { label: "Waiting for the ChooLink team", active: status === "PENDING_APPROVAL" },
    { label: "Being sent", active: status === "REQUESTED" || status === "PROCESSING" },
    { label: "Refunded", active: status === "COMPLETED" },
  ];
  const current = steps.findIndex((step) => step.active);
  return (
    <ol className="grid gap-2 sm:grid-cols-3">
      {steps.map((step, index) => {
        const done = status === "COMPLETED" || (current >= 0 && index < current);
        return (
          <li
            key={step.label}
            className={`rounded-lg px-3 py-2 text-[13px] leading-[18px] font-semibold ${
              step.active || done ? "bg-navy text-white" : "bg-navy-50 text-ink-muted"
            }`}
          >
            <span className="mr-2 tabular-nums">{done ? "✓" : index + 1}</span>
            {step.label}
          </li>
        );
      })}
    </ol>
  );
}

export function RefundPromiseCard({ refunds }: { refunds: RefundDto[] }) {
  const supportPhone = useSetting<string | null>("support.contact_phone", null);
  const supportEmail = useSetting<string | null>("support.contact_email", null);
  if (refunds.length === 0) return null;

  return (
    <Card className="flex flex-col gap-4 border-gold/40 bg-gold-100/30 p-4 md:p-5">
      <h2 className="text-[18px] leading-6 font-bold text-navy">Refund</h2>
      <ul className="flex flex-col gap-4">
        {refunds.map((refund) => (
          <li key={refund.id} className="flex flex-col gap-3">
            <p className="text-[15px] leading-[22px] text-ink">
              <strong className="tabular-nums">{formatGhs(refund.amountGhs)}</strong>{" "}
              {refund.status === "COMPLETED"
                ? "has been refunded to the account you paid with."
                : `will be refunded to the account you paid with by ${promisedDate(refund.dueBy)}.`}
            </p>
            {refund.status === "FAILED" || refund.status === "NEEDS_ATTENTION" ? (
              <p className="text-[15px] font-semibold text-navy">Our team is working on it.</p>
            ) : (
              <Progress status={refund.status} />
            )}
            {refund.overdue ? (
              <p className="text-[14px] leading-5 text-danger">
                This is taking longer than promised – contact support
                {supportPhone ? (
                  <>
                    {" "}
                    <a className="font-semibold underline" href={`tel:${supportPhone}`}>
                      {formatPhone(supportPhone)}
                    </a>
                  </>
                ) : null}
                {supportPhone && supportEmail ? " or " : null}
                {supportEmail ? (
                  <a className="font-semibold underline" href={`mailto:${supportEmail}`}>
                    {supportEmail}
                  </a>
                ) : null}
                .
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
