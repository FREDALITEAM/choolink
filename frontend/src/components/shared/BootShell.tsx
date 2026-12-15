"use client";

import { useEffect } from "react";
import Image from "next/image";

export function BootShell() {
  useEffect(() => {
    document.getElementById("cl-boot")?.classList.add("cl-boot-ready");
  }, []);

  return (
    <div id="cl-boot" aria-label="Opening ChooLink">
      <div className="cl-boot-glow cl-boot-glow-one" aria-hidden="true" />
      <div className="cl-boot-glow cl-boot-glow-two" aria-hidden="true" />
      <div className="cl-boot-inner">
        <div className="cl-boot-mark-wrap">
          <Image
            className="cl-boot-mark"
            src="/brand/symbol.svg"
            alt=""
            width={72}
            height={72}
            priority
          />
        </div>
        <div className="cl-boot-copy">
          <p className="cl-boot-title">Good food. Good people.</p>
          <p className="cl-boot-tagline">A little warmth is on the way.</p>
        </div>
        <div className="cl-boot-loading" role="status">
          <span className="cl-boot-spinner" aria-hidden="true" />
          <span>Setting the table…</span>
        </div>
        <div className="cl-boot-connection" role="alert" aria-live="polite">
          <span className="cl-boot-connection-icon" aria-hidden="true">!</span>
          <p id="cl-boot-message">
            ChooLink is taking longer than usual to open. Check your connection and try again.
          </p>
          <button id="cl-boot-retry" type="button">Try again</button>
        </div>
      </div>
    </div>
  );
}
