"use client";

import { useEffect, useRef } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import {
  Ban,
  Bell,
  Boxes,
  Bike,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Heart,
  HandCoins,
  Landmark,
  MessageSquareWarning,
  Megaphone,
  RotateCcw,
  Store,
  ShieldCheck,
  TimerOff,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { sessionApi } from "@/lib/api/client";
import { formatRelative } from "@/lib/format/dates";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { cn } from "@/lib/utils";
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
  REVIEW_REPLY: MessageSquareWarning,
  REVIEW_HIDDEN: MessageSquareWarning,
  CANCELLATION_DECIDED: ClipboardList,
  REFUND_UPDATE: RotateCcw,
  ADMIN_ALERT: MessageSquareWarning,
  VENDOR_POLICY_UPDATE: ShieldCheck,
  VENDOR_DEBT_UPDATE: HandCoins,
  PAY_FOR_ME_PAID: HandCoins,
  COMMUNITY_FUNDED: Users,
  COMMUNITY_HIDDEN: MessageSquareWarning,
  GROUP_ORDER: UsersRound,
  THANK_YOU_RECEIVED: Heart,
  VENDOR_NEW_ORDER: ClipboardList,
  VENDOR_ORDER_REMINDER: TimerOff,
  VENDOR_ORDER_TIMED_OUT: TimerOff,
  VENDOR_CANCELLATION_REQUESTED: ClipboardList,
  VENDOR_ORDER_CANCELLED: Ban,
  VENDOR_APPLICATION_UPDATE: Store,
  VENDOR_PAYOUT_UPDATE: Landmark,
  VENDOR_NEW_REVIEW: MessageSquareWarning,
  VENDOR_RELIABILITY: CheckCircle2,
  VENDOR_LOW_STOCK: Boxes,
  ADMIN_MESSAGE: Megaphone,
  TEST: Megaphone,
};

const dayKey = (iso: string | number) => new Date(iso).toISOString().slice(0, 10); // UTC = Ghana time

function vendorOrderId(notification: NotificationDto): string | null {
  const dataOrderId = notification.data?.orderId;
  if (typeof dataOrderId === "string" && dataOrderId) return dataOrderId;
  const match = notification.url?.match(/^\/vendor\/orders\/([^/?#]+)/);
  return match?.[1] ?? null;
}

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
  const supersededRead = useRef(new Set<string>());
  const closedOrderIds = new Set(
    items
      .filter(
        (notification) =>
          notification.type === "VENDOR_ORDER_TIMED_OUT" ||
          notification.type === "VENDOR_ORDER_CANCELLED",
      )
      .map(vendorOrderId)
      .filter((orderId): orderId is string => orderId !== null),
  );
  const staleOrderPrompts = items.filter(
    (notification) =>
      (notification.type === "VENDOR_NEW_ORDER" ||
        notification.type === "VENDOR_ORDER_REMINDER") &&
      closedOrderIds.has(vendorOrderId(notification) ?? ""),
  );
  useEffect(() => {
    const unreadIds = staleOrderPrompts
      .filter((notification) => !notification.read && !supersededRead.current.has(notification.id))
      .map((notification) => notification.id);
    if (unreadIds.length === 0) return;
    unreadIds.forEach((id) => supersededRead.current.add(id));
    markRead(unreadIds);
  }, [markRead, staleOrderPrompts]);

  const visibleItems = items.filter((notification) => !staleOrderPrompts.includes(notification));
  const today = now === null ? null : dayKey(now);
  const groups = [
    {
      title: "Today",
      items: visibleItems.filter((n) => today !== null && dayKey(n.createdAt) === today),
    },
    {
      title: "Earlier",
      items: visibleItems.filter((n) => today === null || dayKey(n.createdAt) !== today),
    },
  ].filter((g) => g.items.length > 0);

  async function open(n: NotificationDto) {
    if (!n.read) markRead([n.id]);
    onNavigate?.();
    let target: string | null | undefined;
    switch (n.type) {
      case "GROUP_ORDER":
        target =
          (typeof n.data?.groupId === "string" ? `/groups/${n.data.groupId}` : undefined) ??
          n.url;
        break;
      case "REVIEW_REPLY":
      case "REVIEW_HIDDEN":
        target =
          n.url ?? (typeof n.data?.orderId === "string" ? `/orders/${n.data.orderId}` : undefined);
        break;
      case "VENDOR_NEW_REVIEW":
        target = "/vendor/reviews";
        break;
      case "VENDOR_RELIABILITY":
        target = "/vendor";
        break;
      case "VENDOR_LOW_STOCK":
        target = "/vendor/menu";
        break;
      case "VENDOR_POLICY_UPDATE":
        target = "/vendor/refund-policy";
        break;
      case "VENDOR_DEBT_UPDATE":
        target = n.url ?? "/vendor/balance";
        break;
      case "ADMIN_ALERT":
        target =
          (n.url?.startsWith("/admin/vendors/") && typeof n.data?.vendorId === "string"
            ? n.url
            : undefined) ??
          n.url ??
          (typeof n.data?.refundId === "string" ? `/admin/refunds/${n.data.refundId}` : undefined);
        break;
      default:
        target = n.url;
    }
    if (!target) return;
    let safeTarget = "/notifications";
    if (target.startsWith("/") && !target.startsWith("//")) {
      try {
        const url = new URL(target, window.location.origin);
        if (url.origin === window.location.origin)
          safeTarget = `${url.pathname}${url.search}${url.hash}`;
      } catch {
        safeTarget = "/notifications";
      }
    }
    // A vendor notification opens in the workspace it belongs to.
    if (n.vendorId && safeTarget.startsWith("/vendor")) {
      await sessionApi.post("vendor", { body: { vendorId: n.vendorId } }).catch(() => undefined);
    }
    router.push(safeTarget as Route);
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
              return (
                <li key={n.id}>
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
                          "line-clamp-2 text-[15px] leading-5 break-words text-navy",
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
                        {n.type === "ADMIN_MESSAGE" || n.type === "TEST" ? (
                          <span className="mr-1 font-semibold text-navy">Announcement ·</span>
                        ) : null}
                        {now === null ? "" : formatRelative(n.createdAt, new Date(now))}
                      </span>
                    </span>
                    {!n.read ? (
                      <span aria-hidden className="mt-2 size-2.5 shrink-0 rounded-full bg-gold" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
