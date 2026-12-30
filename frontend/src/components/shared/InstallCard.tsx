"use client";

import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import { haptic } from "@/lib/pwa/environment";
import { dismissInstall, promptInstall, useInstallOffer } from "@/lib/pwa/install";

/** An inline "Install ChooLink" card on order & home views. Snoozes for 7 days when dismissed. */
export function InstallCard() {
  const offer = useInstallOffer();
  if (!offer) return null;

  return (
    <Card className="flex items-start gap-3 border-gold/30 bg-gradient-to-br from-surface via-surface to-gold-100/35 p-4 shadow-card">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-navy text-gold">
        {offer === "ios" ? (
          <Share size={20} strokeWidth={1.75} aria-hidden />
        ) : (
          <Download size={20} strokeWidth={1.75} aria-hidden />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-[15px] leading-5 font-bold text-navy">Install ChooLink app</p>
        {offer === "ios" ? (
          <p className="text-[13px] leading-[18px] text-ink-muted">
            Tap <span className="font-semibold text-navy">Share</span> in Safari, then{" "}
            <span className="font-semibold text-navy">Add to Home Screen</span> to open ChooLink
            like a native app.
          </p>
        ) : (
          <>
            <p className="text-[13px] leading-[18px] text-ink-muted">
              Open straight from your home screen with faster loading and instant order alerts.
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  haptic("light");
                  void promptInstall();
                }}
              >
                Install app
              </Button>
              <Button size="sm" variant="ghost" onClick={dismissInstall}>
                Not now
              </Button>
            </div>
          </>
        )}
      </div>
      <IconButton label="Dismiss install suggestion" size="sm" onClick={dismissInstall}>
        <X size={18} strokeWidth={1.75} />
      </IconButton>
    </Card>
  );
}
