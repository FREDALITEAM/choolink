"use client";

import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import { dismissInstall, promptInstall, useInstallOffer } from "@/lib/pwa/install";

/** A quiet "Install ChooLink" card after the second visit or an order. Dismissed once, gone for good. */
export function InstallCard() {
  const offer = useInstallOffer();
  if (!offer) return null;

  return (
    <Card className="flex items-start gap-3 p-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-navy text-gold">
        {offer === "ios" ? (
          <Share size={20} strokeWidth={1.75} aria-hidden />
        ) : (
          <Download size={20} strokeWidth={1.75} aria-hidden />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-[15px] leading-5 font-bold text-navy">Install ChooLink</p>
        {offer === "ios" ? (
          <p className="text-[13px] leading-[18px] text-ink-muted">
            Tap <span className="font-semibold">Share</span>, then{" "}
            <span className="font-semibold">Add to Home Screen</span> to open ChooLink like an app.
          </p>
        ) : (
          <>
            <p className="text-[13px] leading-[18px] text-ink-muted">
              Open it from your home screen and get order updates faster.
            </p>
            <Button
              size="sm"
              variant="secondary"
              className="mt-1 w-fit"
              onClick={() => void promptInstall()}
            >
              Install
            </Button>
          </>
        )}
      </div>
      <IconButton label="Dismiss install suggestion" size="sm" onClick={dismissInstall}>
        <X size={18} strokeWidth={1.75} />
      </IconButton>
    </Card>
  );
}
