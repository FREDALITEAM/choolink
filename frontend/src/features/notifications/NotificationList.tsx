"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import {
  Ban,
  Bell,
  Bike,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Heart,
  HandCoins,
  Landmark,
  MessageSquareWarning,
  RotateCcw,
  Store,
  ShieldCheck,
  TimerOff,
  Users,
  type LucideIcon,
} from "lucide-react";
import { sessionApi } from "@/lib/api/client";
import { formatRelative } from "@/lib/format/dates";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { cn } from "@/lib/utils";
import { ThankYouCard } from "@/features/community/ThankYouCard";
import { useMarkRead, type NotificationDto } from "./hooks";

// one icon per NotificationType in the backend's lib/notifications/types.ts
const ICONS: Record<string, LucideIcon> = {
  ORDER_PAID: CheckCircle2,
  ORDER_ACCEPTED: CheckCircle2,
  ORDER_REJECTED: Ban,
  ORDER_PREPARING: ChefHat,
  ORDER_READY: ChefHat,
  ORDER_OUT_FOR_DELIVERY: Bike,
  ORDER_DELIVERY_ATTEMPTED: Bike,
  ORDER_COMPLETED: CheckCircle2,
  ORDER_CANCELLED: Ban,
  ORDER_EXPIRED: TimerOff,
  CANCELLATION_DECIDED: ClipboardList,
  REFUND_UPDATE: RotateCcw,
  ADMIN_ALERT: MessageSquareWarning,
  VENDOR_POLICY_UPDATE: ShieldCheck,
  VENDOR_DEBT_UPDATE: HandCoins,
  PAY_FOR_ME_PAID: HandCoins,
  COMMUNITY_FUNDED: Users,
  COMMUNITY_HIDDEN: MessageSquareWarning,
  THANK_YOU_RECEIVED: Heart,
  VENDOR_NEW_ORDER: ClipboardList,
  VENDOR_ORDER_TIMED_OUT: TimerOff,
  VENDOR_CANCELLATION_REQUESTED: ClipboardList,
  VENDOR_ORDER_CANCELLED: Ban,
  VENDOR_APPLICATION_UPDATE: Store,
  VENDOR_PAYOUT_UPDATE: Landmark,
};

const dayKey = (iso: string | number) => new Date(iso).toISOString().slice(0, 10); // UTC = Ghana time

export function NotificationItems({
  items,
  compact,
  onNavigate,
}: {
  items: NotificationDto[];
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const now = useNowMinute();
  const { markRead } = useMarkRead();
  const today = now === null ? null : dayKey(now);
  const groups = [
    { title: "Today", items: items.filter((n) => today !== null && dayKey(n.createdAt) === today) },
    {
      title: "Earlier",
      items: items.filter((n) => today === null || dayKey(n.createdAt) !== today),
    },
  ].filter((g) => g.items.length > 0);

  async function open(n: NotificationDto) {
    if (!n.read) markRead([n.id]);
    onNavigate?.();
    const target =
      n.type === "VENDOR_POLICY_UPDATE"
        ? "/vendor/refund-policy"
        : n.type === "VENDOR_DEBT_UPDATE"
          ? n.url ?? "/vendor/balance"
        : n.url ??
          (n.type === "ADMIN_ALERT" && typeof n.data?.refundId === "string"
            ? `/admin/refunds/${n.data.refundId}`
            : null);
    if (!target) return;
    // A vendor notification opens in the workspace it belongs to.
    if (n.vendorId && target.startsWith("/vendor")) {
      await sessionApi.post("vendor", { body: { vendorId: n.vendorId } }).catch(() => undefined);
    }
    router.push(target as Route);
  }

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title} className="flex flex-col gap-1">
          <h2 className="px-1 text-[13px] leading-[18px] font-bold text-ink-muted uppercase">
            {group.title}
          </h2>
          <ul className="flex flex-col">
            {group.items.map((n) => {
              const Icon = ICONS[n.type] ?? Bell;
              const attentionAlert = n.type === "ADMIN_ALERT" && n.data?.needsAttention === true;
              const data = n.data;
              const richThankYou =
                n.type === "THANK_YOU_RECEIVED" &&
                data?.kind === "THANK_YOU" &&
                typeof data.senderName === "string" &&
                typeof data.message === "string" &&
                typeof data.meals === "string" &&
                typeof data.vendorName === "string";
              return (
                <li key={n.id}>
                  {richThankYou ? (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={`Thank-you message from ${data.senderName}`}
                      onClick={() => void open(n)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          void open(n);
                        }
                      }}
                      className="cursor-pointer rounded-xl focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                    >
                      <ThankYouCard
                        senderName={data.senderName as string}
                        message={data.message as string}
                        meals={data.meals as string}
                        vendorName={data.vendorName as string}
                        className={!n.read ? "ring-1 ring-gold/50" : ""}
                      />
                    </div>
                  ) : (
                  <button
                    type="button"
                    onClick={() => void open(n)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl p-3 text-left hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
                      !n.read && "bg-gold-100/60",
                      attentionAlert && "border border-danger/30 bg-danger-50 hover:bg-danger-50",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-full",
                        n.read ? "bg-navy-50 text-ink-muted" : "bg-navy text-gold",
                        attentionAlert && "bg-danger text-white",
                      )}
                    >
                      <Icon size={20} strokeWidth={1.75} aria-hidden />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span
                        className={cn(
                          "text-[15px] leading-5 text-navy",
                          n.read ? "font-semibold" : "font-bold",
                        )}
                      >
                        {n.title}
                        {!n.read ? <span className="sr-only"> (unread)</span> : null}
                      </span>
                      {n.body ? (
                        <span
                          className={cn(
                            "text-[13px] leading-[18px] text-ink",
                            compact && "line-clamp-2",
                          )}
                        >
                          {n.body}
                        </span>
                      ) : null}
                      <span className="text-[12px] leading-4 text-ink-muted">
                        {now === null ? "" : formatRelative(n.createdAt, new Date(now))}
                      </span>
                    </span>
                    {!n.read ? (
                      <span aria-hidden className="mt-2 size-2.5 shrink-0 rounded-full bg-gold" />
                    ) : null}
                  </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
