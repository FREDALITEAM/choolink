"use client";

import type { ComponentProps } from "react";
import { useOnline } from "@/lib/hooks/useOnline";
import { Button } from "./Button";

/**
 * A Button for actions that change something on the server (pay, place, accept, save). Offline it is disabled; the
 * offline banner says why ("Changes are paused until you're back online"). Nothing is ever queued for later.
 */
export function NetworkButton({ disabled, ...props }: ComponentProps<typeof Button>) {
  const online = useOnline();
  return <Button {...props} disabled={disabled || !online} aria-disabled={!online || undefined} />;
}
