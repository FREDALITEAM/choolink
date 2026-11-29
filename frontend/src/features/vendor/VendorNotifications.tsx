"use client";

import type { Route } from "next";
import { NotificationsView } from "@/features/notifications/NotificationsView";
import { useVendor } from "./VendorContext";

/** The workspace's own notifications: every one opens inside the portal. */
export function VendorNotifications() {
  const { active } = useVendor();
  return (
    <NotificationsView
      key={active.id}
      vendorId={active.id}
      settingsHref={"/vendor/settings/alerts" as Route}
      emptyDescription="New orders, cancellation requests and updates about your store appear here."
    />
  );
}
