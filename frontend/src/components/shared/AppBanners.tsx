"use client";

import { MaintenanceBanner } from "@/components/shared/MaintenanceBanner";
import { OfflineBanner } from "@/components/shared/OfflineBanner";
import { useSetting } from "@/lib/config/ConfigProvider";

/** The notices every screen can show: offline, and the platform's maintenance message. */
export function AppBanners() {
  const message = useSetting<string | null>("maintenance.banner", null);
  return (
    <>
      <OfflineBanner />
      <MaintenanceBanner message={message} />
    </>
  );
}
