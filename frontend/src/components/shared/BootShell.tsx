"use client";

import { useEffect } from "react";
import Image from "next/image";

export function BootShell() {
  useEffect(() => {
    document.getElementById("cl-boot")?.classList.add("cl-boot-ready");
  }, []);

  return (
    <div id="cl-boot" aria-label="Loading ChooLink">
      <div className="cl-boot-inner">
        <Image
          className="cl-boot-mark"
          src="/brand/symbol.svg"
          alt=""
          width={72}
          height={72}
          priority
        />
        <span>Good food, good people.</span>
        <span className="cl-boot-spinner" aria-hidden="true" />
      </div>
    </div>
  );
}
