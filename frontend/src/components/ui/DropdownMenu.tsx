"use client";

import Link from "next/link";
import type { Route } from "next";
import type { ReactNode } from "react";
import { DropdownMenu as RadixMenu } from "radix-ui";
import { cn } from "@/lib/utils";

type ItemBase = { label: string; icon?: ReactNode; destructive?: boolean; disabled?: boolean };

export type MenuItem =
  | ({ type?: "item"; onSelect: () => void; href?: undefined } & ItemBase)
  | ({ type?: "item"; href: Route; onSelect?: undefined } & ItemBase)
  | { type: "label"; label: string; description?: string }
  | { type: "separator" };

type Props = {
  /** The element that opens the menu. It must be a single focusable element such as a Button. */
  trigger: ReactNode;
  items: readonly MenuItem[];
  align?: "start" | "center" | "end";
};

const itemClass =
  "flex h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-[15px] font-medium outline-none select-none data-[disabled]:opacity-50 data-[highlighted]:bg-navy-50";

export function DropdownMenu({ trigger, items, align = "end" }: Props) {
  return (
    <RadixMenu.Root modal={false}>
      <RadixMenu.Trigger asChild>{trigger}</RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content
          align={align}
          sideOffset={6}
          className="z-50 min-w-56 rounded-xl border border-line bg-white p-1 shadow-raised data-[state=open]:animate-pop-in"
        >
          {items.map((item, index) => {
            if (item.type === "separator") {
              return <RadixMenu.Separator key={index} className="my-1 h-px bg-line" />;
            }
            if (item.type === "label") {
              return (
                <RadixMenu.Label key={item.label} className="flex flex-col px-3 py-2">
                  <span className="text-[15px] leading-5 font-semibold text-navy">
                    {item.label}
                  </span>
                  {item.description ? (
                    <span className="text-[13px] leading-[18px] font-medium text-ink-muted">
                      {item.description}
                    </span>
                  ) : null}
                </RadixMenu.Label>
              );
            }
            const content = (
              <>
                {item.icon ? <span className="shrink-0">{item.icon}</span> : null}
                {item.label}
              </>
            );
            const className = cn(itemClass, item.destructive ? "text-danger" : "text-ink");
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
