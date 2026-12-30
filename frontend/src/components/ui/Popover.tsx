"use client";

import type { ReactNode } from "react";
import { Popover as RadixPopover } from "radix-ui";
import { cn } from "@/lib/utils";

type Props = {
  trigger: ReactNode;
  /** Names the popover for screen readers, for example "Delivery fee details". */
  label: string;
  children: ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
};

export function Popover({ trigger, label, children, align = "center", className }: Props) {
  return (
    <RadixPopover.Root>
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          aria-label={label}
          align={align}
          sideOffset={6}
          collisionPadding={16}
          className={cn(
            "z-50 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface-elevated p-4 text-[15px] text-ink shadow-raised focus-visible:outline-none data-[state=open]:animate-pop-in",
            className,
          )}
        >
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
