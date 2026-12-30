import { Check } from "lucide-react";
import type { OrderEventDto } from "@/lib/api/types/marketplace";
import { formatDateTime } from "@/lib/format/dates";
import { cn } from "@/lib/utils";

type Props = {
  events: readonly OrderEventDto[];
  timedOut?: boolean;
  statusLabel?: string | null;
  className?: string;
};

// Order events are the order statuses plus the ones below (see addEvent() in order.shared.ts).
const LABELS: Record<string, string> = {
  CREATED: "Order placed",
  AWAITING_PAYMENT: "Waiting for payment",
  AWAITING_ACCEPTANCE: "Paid. Waiting for the vendor",
  VENDOR_NOTIFIED: "Vendor notified",
  ACCEPTED: "Vendor accepted your order",
  PREPARING: "Preparing your food",
  READY: "Ready",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERY_ATTEMPTED: "Delivery attempted",
  COMPLETED: "Completed",
  REJECTED: "Rejected by the vendor",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  CANCELLATION_REQUESTED: "Cancellation requested",
  CANCELLATION_DECLINED: "Cancellation declined",
  DELIVERY_DETAILS_CHANGED: "Delivery details changed",
  HANDOVER_CODE_WRONG: "Wrong handover code entered",
  HANDOVER_UNLOCKED: "Handover unlocked by ChooLink",
};

const BAD_ENDINGS = new Set(["REJECTED", "CANCELLED", "EXPIRED"]);

function label(event: string, timedOut: boolean, statusLabel?: string | null) {
  if (event === "REJECTED" && timedOut) return statusLabel ?? "Time up";
  if (LABELS[event]) return LABELS[event];
  const text = event.toLowerCase().replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Vertical steps from the order's `timeline`. Done steps are success dots; the latest one gets the gold dot. */
export function OrderTimeline({ events, timedOut = false, statusLabel, className }: Props) {
  const lastIndex = events.length - 1;
  const finished =
    events.length > 0 &&
    (events[lastIndex].event === "COMPLETED" || BAD_ENDINGS.has(events[lastIndex].event));

  return (
    <ol aria-label="Order progress" className={cn("flex flex-col", className)}>
      {events.map((event, index) => {
        const current = index === lastIndex && !finished;
        const timedOutEvent = timedOut && event.event === "REJECTED";
        const bad = BAD_ENDINGS.has(event.event) && !timedOutEvent;
        return (
          <li
            key={`${event.event}-${event.at}-${index}`}
            aria-current={current ? "step" : undefined}
            className="relative flex gap-3 pb-5 last:pb-0"
          >
            {index < lastIndex ? (
              <span aria-hidden className="absolute top-6 bottom-0 left-[11px] w-0.5 bg-line" />
            ) : null}
            <span
              aria-hidden
              className={cn(
                "z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
                current && "bg-gold ring-4 ring-gold-100",
                !current && !bad && !timedOutEvent && "bg-success text-white",
                !current && bad && "bg-danger text-white",
                !current && timedOutEvent && "bg-warning text-brand-navy-deep",
              )}
            >
              {current ? (
                <span className="size-2 rounded-full bg-brand-navy-deep" />
              ) : (
                <Check size={14} strokeWidth={3} />
              )}
            </span>
            <div className="flex flex-col">
              <p
                className={cn(
                  "text-[15px] leading-6",
                  current ? "font-bold text-navy" : "font-semibold text-ink",
                )}
              >
                {label(event.event, timedOut, statusLabel)}
              </p>
              <p className="text-[13px] leading-[18px] font-medium text-ink-muted">
                <time dateTime={event.at}>{formatDateTime(event.at)}</time>
              </p>
              {event.note ? (
                <p className="pt-0.5 text-[13px] leading-[18px] text-ink">{event.note}</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
