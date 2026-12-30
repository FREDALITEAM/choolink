"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";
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
  /** A sticky action area at the bottom, for example the main button. */
  footer?: ReactNode;
  className?: string;
};

const CLOSE_DISTANCE = 96;

/**
 * Bottom sheet below 768px, right-hand drawer from 768px up. On mobile it closes on a swipe down from either the
 * handle or the title bar, contains overscroll cleanly inside the body, and pads the bottom safe area even without a
 * footer. Focus is trapped; Esc closes it.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
}: Props) {
  const restoreFocus = useRestoreFocus();
  const content = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dragStart = useRef<number | null>(null);

  function move(offset: number, animate: boolean) {
    const el = content.current;
    if (!el) return;
    el.style.transition = animate ? "transform 200ms cubic-bezier(0.16, 1, 0.3, 1)" : "none";
    el.style.transform = offset > 0 ? `translateY(${offset}px)` : "";
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (window.matchMedia("(min-width: 768px)").matches) return;
    if (event.target instanceof Element && event.target.closest("button, a, input, select, textarea")) {
      return;
    }
    dragStart.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (dragStart.current === null) return;
    move(Math.max(0, event.clientY - dragStart.current), false);
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (dragStart.current === null) return;
    const distance = event.clientY - dragStart.current;
    dragStart.current = null;
    if (distance > CLOSE_DISTANCE) {
      move(0, false);
      closeButton.current?.click();
    } else {
      move(0, true);
    }
  }

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-brand-navy-deep/55 backdrop-blur-[2px] data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in dark:bg-black/70" />
        <RadixDialog.Content
          {...restoreFocus}
          ref={content}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed z-50 flex flex-col border-t border-line/60 bg-surface-elevated shadow-raised focus-visible:outline-none md:border-t-0 md:border-l",
            "inset-x-0 bottom-0 max-h-[90dvh] rounded-t-[20px] data-[state=closed]:animate-sheet-down data-[state=open]:animate-sheet-up",
            "md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-full md:max-w-md md:rounded-none md:rounded-l-[20px] md:data-[state=closed]:animate-sheet-right-out md:data-[state=open]:animate-sheet-right",
            className,
          )}
        >
          <div
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className="touch-none select-none md:touch-auto"
          >
            <div aria-hidden className="flex h-6 shrink-0 cursor-grab items-center justify-center md:hidden">
              <span className="h-1 w-10 rounded-full bg-line" />
            </div>
            <div className="flex items-start justify-between gap-4 px-5 pt-1 pb-3 md:pt-5">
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
              <RadixDialog.Close
                ref={closeButton}
                aria-label="Close"
                className="-mt-1 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-navy hover:bg-navy-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
              >
                <X size={20} strokeWidth={1.75} aria-hidden />
              </RadixDialog.Close>
            </div>
          </div>
          <div
            className={cn(
              "flex-1 overflow-y-auto overscroll-contain px-5",
              footer ? "pb-4" : "pb-[calc(1.25rem+env(safe-area-inset-bottom))]",
            )}
          >
            {children}
          </div>
          {footer ? (
            <div className="border-t border-line bg-surface-elevated px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {footer}
            </div>
          ) : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
