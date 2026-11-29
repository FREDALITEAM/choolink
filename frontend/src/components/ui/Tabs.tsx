"use client";

import type { ReactNode } from "react";
import { Tabs as RadixTabs } from "radix-ui";
import { cn } from "@/lib/utils";

export type TabItem = {
  value: string;
  label: string;
  /** A count or dot beside the label, for example the number of new orders. */
  badge?: ReactNode;
  content: ReactNode;
};

type Props = {
  items: readonly TabItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  label: string;
  className?: string;
};

export function Tabs({ items, value, defaultValue, onValueChange, label, className }: Props) {
  return (
    <RadixTabs.Root
      value={value}
      defaultValue={defaultValue ?? items[0]?.value}
      onValueChange={onValueChange}
      className={className}
    >
      <RadixTabs.List
        aria-label={label}
        className="flex gap-1 overflow-x-auto border-b border-line"
      >
        {items.map((item) => (
          <RadixTabs.Trigger
            key={item.value}
            value={item.value}
            className="group relative inline-flex h-11 shrink-0 items-center gap-2 px-4 text-[15px] leading-5 font-semibold text-ink-muted transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none focus-visible:ring-inset data-[state=active]:text-navy"
          >
            {item.label}
            {item.badge}
            <span
              aria-hidden
              className={cn(
                "absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-gold opacity-0 transition-opacity",
                "group-data-[state=active]:opacity-100",
              )}
            />
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {items.map((item) => (
        <RadixTabs.Content
          key={item.value}
          value={item.value}
          className="pt-4 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          {item.content}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}
