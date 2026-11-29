"use client";

import dynamic from "next/dynamic";
import { Bell } from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";

/**
 * Header pieces built on Radix overlays (dropdown, popover). They load right after the page instead of with it, which
 * keeps them out of the first-load JavaScript (phase 10 budget). The placeholders have the same size, so nothing moves.
 */
export const LazyAccountMenu = dynamic(() => import("./AccountMenu").then((m) => m.AccountMenu), {
  ssr: false,
  loading: () => <Skeleton className="size-11 rounded-full" />,
});

export const LazyNotificationsBell = dynamic(
  () => import("./NotificationsBell").then((m) => m.NotificationsBell),
  {
    ssr: false,
    loading: () => (
      <span aria-hidden className="inline-flex size-11 items-center justify-center text-navy/40">
        <Bell size={24} strokeWidth={1.75} />
      </span>
    ),
  },
);
