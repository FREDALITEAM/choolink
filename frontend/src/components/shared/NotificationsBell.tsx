"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { Popover as RadixPopover } from "radix-ui";
import { Bell } from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";
import { useMe } from "@/features/auth/hooks";
import { useMarkRead, useNotifications, useUnreadCount } from "@/features/notifications/hooks";
import { NotificationItems } from "@/features/notifications/NotificationList";
import { useIsMobile } from "@/lib/hooks/useMediaQuery";

const bellClass =
  "relative inline-flex size-11 items-center justify-center rounded-lg text-navy hover:bg-navy-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none";

function Badge({ unread }: { unread: number }) {
  if (unread <= 0) return null;
  return (
    <span
      aria-hidden
      className="absolute top-1 right-0.5 flex min-w-5 items-center justify-center rounded-full bg-gold px-1 text-[11px] leading-5 font-bold text-brand-navy-deep tabular-nums"
    >
      {unread > 99 ? "99+" : unread}
    </span>
  );
}

function Latest({
  onNavigate,
  allHref,
  vendorId,
}: {
  onNavigate: () => void;
  allHref: Route;
  vendorId?: string;
}) {
  const query = useNotifications(true, vendorId);
  const { markRead, isPending } = useMarkRead();
  const items = (query.data?.pages[0]?.data ?? []).slice(0, 6);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <p className="text-[15px] font-bold text-navy">Notifications</p>
        <button
          type="button"
          disabled={isPending || !items.some((n) => !n.read)}
          onClick={() => markRead(vendorId ? items.filter((n) => !n.read).map((n) => n.id) : "all")}
          className="text-[13px] font-semibold text-navy underline-offset-4 hover:underline disabled:text-ink-muted disabled:no-underline"
        >
          Mark all as read
        </button>
      </div>
      <div className="max-h-[60dvh] overflow-y-auto overscroll-contain">
        {query.isPending ? (
          <Skeleton className="h-32 rounded-xl" />
        ) : items.length === 0 ? (
          <p className="p-3 text-[15px] text-ink-muted">No notifications yet.</p>
        ) : (
          <NotificationItems items={items} compact onNavigate={onNavigate} />
        )}
      </div>
      <Link
        href={allHref}
        onClick={onNavigate}
        className="rounded-lg p-2 text-center text-[15px] font-semibold text-navy hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
      >
        See all notifications
      </Link>
    </div>
  );
}

/**
 * The bell with the unread count: a link on phones, a popover with the latest items from 768px. `allHref` is the full
 * list in the current area (the vendor workspace has its own, so a vendor never lands in the customer space).
 */
export function NotificationsBell({
  allHref = "/notifications" as Route,
  vendorId,
}: {
  allHref?: Route;
  /** In the vendor portal: count and list only this workspace's notifications. */
  vendorId?: string;
}) {
  const me = useMe();
  const unread = useUnreadCount(Boolean(me.data), vendorId).data ?? 0;
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  if (!me.data) return null;
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  if (isMobile) {
    return (
      <Link href={allHref} aria-label={label} className={bellClass}>
        <Bell size={24} strokeWidth={1.75} aria-hidden />
        <Badge unread={unread} />
      </Link>
    );
  }

  return (
    <RadixPopover.Root open={open} onOpenChange={setOpen}>
      <RadixPopover.Trigger aria-label={label} className={bellClass}>
        <Bell size={24} strokeWidth={1.75} aria-hidden />
        <Badge unread={unread} />
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          aria-label="Latest notifications"
          align="end"
          sideOffset={6}
          collisionPadding={16}
          className="z-50 w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface-elevated p-3 shadow-raised focus-visible:outline-none data-[state=open]:animate-pop-in"
        >
          {open ? <Latest onNavigate={() => setOpen(false)} allHref={allHref} vendorId={vendorId} /> : null}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
