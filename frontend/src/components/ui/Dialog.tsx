"use client";

import type { ReactNode } from "react";
import { Dialog as RadixDialog } from "radix-ui";
import { X } from "lucide-react";
import { useRestoreFocus } from "@/lib/hooks/useRestoreFocus";
import { cn } from "@/lib/utils";

type Props = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /** Buttons, right-aligned on desktop and stacked on mobile. */
  footer?: ReactNode;
  /** Set false for confirmations that must be answered with a button. */
  dismissible?: boolean;
  /** Visually hide the heading while keeping an accessible dialog name. */
  hideHeader?: boolean;
  className?: string;
};

/** Centred dialog for confirmations and short forms. Traps focus, closes on Esc, returns focus to the trigger. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  dismissible = true,
  hideHeader = false,
  className,
}: Props) {
  const restoreFocus = useRestoreFocus();
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-brand-navy-deep/55 backdrop-blur-[2px] data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in dark:bg-black/70" />
        <RadixDialog.Content
          {...restoreFocus}
          onInteractOutside={dismissible ? undefined : (event) => event.preventDefault()}
          onEscapeKeyDown={dismissible ? undefined : (event) => event.preventDefault()}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto overscroll-contain rounded-xl border border-line/60 bg-surface-elevated p-5 shadow-raised focus-visible:outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in",
            className,
          )}
        >
          {hideHeader ? (
            <div className="-mb-2 flex justify-end">
              <RadixDialog.Title className="sr-only">{title}</RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="sr-only">{description}</RadixDialog.Description>
              ) : null}
              {dismissible ? (
                <RadixDialog.Close
                  aria-label="Close"
                  className="-mt-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-navy hover:bg-navy-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                >
                  <X size={20} strokeWidth={1.75} aria-hidden />
                </RadixDialog.Close>
              ) : null}
            </div>
          ) : (
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <RadixDialog.Title className="text-[18px] leading-6 font-bold text-navy">
                  {title}
                </RadixDialog.Title>
                {description ? (
                  <RadixDialog.Description className="text-[15px] leading-[22px] text-ink-muted">
                    {description}
                  </RadixDialog.Description>
                ) : null}
              </div>
              {dismissible ? (
                <RadixDialog.Close
                  aria-label="Close"
                  className="-mt-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-navy hover:bg-navy-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                >
                  <X size={20} strokeWidth={1.75} aria-hidden />
                </RadixDialog.Close>
              ) : null}
            </div>
          )}
          {children}
          {footer ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>
          ) : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
