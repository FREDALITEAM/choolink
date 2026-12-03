"use client";

import { MaintenanceBanner } from "@/components/shared/MaintenanceBanner";
import { ConnectionBanner } from "@/components/shared/ConnectionBanner";
import { useSetting } from "@/lib/config/ConfigProvider";

/** The notices every screen can show: connection (offline or slow), and the platform's maintenance message. */
export function AppBanners() {
  const message = useSetting<string | null>("maintenance.banner", null);
  return (
    <>
      <ConnectionBanner />
      <MaintenanceBanner message={message} />
    </>
  );
}
