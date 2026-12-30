"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";

export function RefreshAppButton() {
  const [refreshing, setRefreshing] = useState(false);

  function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    window.setTimeout(() => window.location.reload(), 120);
  }

  return (
    <IconButton
      label={refreshing ? "Refreshing ChooLink" : "Refresh ChooLink"}
      title="Refresh ChooLink"
      disabled={refreshing}
      onClick={refresh}
      className="pwa-hide-standalone hidden md:inline-flex"
    >
      <RefreshCw
        size={20}
        strokeWidth={1.75}
        aria-hidden
        className={refreshing ? "animate-spin" : undefined}
      />
    </IconButton>
  );
}
