"use client";

import { cn } from "@/lib/utils";

type Props = {
  orderNumber: string | null;
  orderNumberDate?: string | null;
  reference: string;
  size?: "lg" | "md" | "sm";
  tone?: "light" | "dark";
  className?: string;
  referenceClassName?: string;
};

function ghanaToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Accra",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function shortDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

const sizes = {
  lg: {
    number: "text-[40px] leading-[1.05] sm:text-[52px]",
    reference: "text-[13px] leading-5",
  },
  md: { number: "text-[30px] leading-9", reference: "text-[12px] leading-4" },
  sm: { number: "text-[18px] leading-6", reference: "text-[11px] leading-4" },
};
const fallbackSizes = {
  lg: "text-[30px] leading-9",
  md: "text-[18px] leading-6",
  sm: "text-[12px] leading-4",
};

export function OrderNumber({
  orderNumber,
  orderNumberDate,
  reference,
  size = "md",
  tone = "light",
  className,
  referenceClassName,
}: Props) {
  if (!orderNumber) {
    return (
      <span
        aria-label={`Reference ${reference}`}
        className={cn(
          "font-mono font-semibold tabular-nums",
          tone === "light" ? "text-navy" : "text-white",
          fallbackSizes[size],
          referenceClassName,
          className,
        )}
      >
        {reference}
      </span>
    );
  }

  const date =
    orderNumberDate && orderNumberDate !== ghanaToday() ? shortDate(orderNumberDate) : "";
  const spokenDigits = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
  ];
  const spokenNumber = /^0\d$/.test(orderNumber)
    ? `zero ${spokenDigits[Number(orderNumber[1])]}`
    : orderNumber;

  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      <span className="flex min-w-0 flex-col">
        <span
          aria-label={`Order number ${spokenNumber}${date ? `, ${date}` : ""}`}
          className={cn(
            "font-extrabold tracking-tight tabular-nums",
            tone === "light" ? "text-navy" : "text-white",
            sizes[size].number,
          )}
        >
          {orderNumber}
          {date ? (
            <span
              className={cn("ml-1 text-[0.5em] font-semibold", tone === "dark" && "text-white/75")}
            >
              · {date}
            </span>
          ) : null}
        </span>
        <span
          aria-label={`Reference ${reference}`}
          className={cn(
            "font-mono tabular-nums",
            tone === "light" ? "text-ink-muted" : "text-white/70",
            sizes[size].reference,
            referenceClassName,
          )}
        >
          {reference}
        </span>
      </span>
    </span>
  );
}
