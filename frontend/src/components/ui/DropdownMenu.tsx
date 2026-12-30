"use client";

import Link from "next/link";
import type { Route } from "next";
import type { ReactNode } from "react";
import { DropdownMenu as RadixMenu } from "radix-ui";
import { cn } from "@/lib/utils";

type ItemBase = {
  label: string;
  icon?: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  /** A count shown after the label (e.g. invitations waiting); hidden when 0. */
  badge?: number;
};

export type MenuItem =
  | ({ type?: "item"; onSelect: () => void; href?: undefined } & ItemBase)
  | ({ type?: "item"; href: Route; onSelect?: undefined } & ItemBase)
  | { type: "label"; label: string; description?: string; leading?: ReactNode }
  | { type: "separator" };

type Props = {
  /** The element that opens the menu. It must be a single focusable element such as a Button. */
  trigger: ReactNode;
  items: readonly MenuItem[];
  align?: "start" | "center" | "end";
};

const itemClass =
  "group flex h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-[14px] font-semibold outline-none select-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-navy-50";

export function DropdownMenu({ trigger, items, align = "end" }: Props) {
  return (
    <RadixMenu.Root modal={false}>
      <RadixMenu.Trigger asChild>{trigger}</RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content
          align={align}
          sideOffset={8}
          className="z-50 min-w-64 rounded-2xl border border-line bg-surface-elevated p-2 shadow-raised data-[state=open]:animate-pop-in"
        >
          {items.map((item, index) => {
            if (item.type === "separator") {
              return <RadixMenu.Separator key={index} className="my-2 h-px bg-line" />;
            }
            if (item.type === "label") {
              return (
                <RadixMenu.Label
                  key={item.label}
                  className="flex items-center gap-3 rounded-xl bg-navy-50/70 px-3 py-3"
                >
                  {item.leading ? <span className="shrink-0">{item.leading}</span> : null}
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[14px] leading-5 font-bold text-navy">
                      {item.label}
                    </span>
                    {item.description ? (
                      <span className="truncate text-[12px] leading-4 font-medium text-ink-muted">
                        {item.description}
                      </span>
                    ) : null}
                  </span>
                </RadixMenu.Label>
              );
            }
            const content = (
              <>
                {item.icon ? (
                  <span
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-lg bg-navy-50 text-navy transition-colors group-data-[highlighted]:bg-white",
                      item.destructive && "bg-danger-50 text-danger group-data-[highlighted]:bg-white",
                    )}
                  >
                    {item.icon}
                  </span>
                ) : null}
                <span className="flex-1">{item.label}</span>
                {item.badge ? (
                  <span
                    aria-label={`${item.badge} waiting`}
                    className="grid min-w-6 place-items-center rounded-full bg-gold px-1.5 text-[12px] leading-6 font-bold text-navy tabular-nums"
                  >
                    {item.badge}
                  </span>
                ) : null}
              </>
            );
            const className = cn(
              itemClass,
              item.destructive ? "text-danger data-[highlighted]:bg-danger-50" : "text-ink",
            );
            return item.href ? (
              <RadixMenu.Item key={item.label} asChild disabled={item.disabled}>
                <Link href={item.href} className={className}>
                  {content}
                </Link>
              </RadixMenu.Item>
            ) : (
              <RadixMenu.Item
                key={item.label}
                disabled={item.disabled}
                onSelect={item.onSelect}
                className={className}
              >
                {content}
              </RadixMenu.Item>
            );
          })}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
}
