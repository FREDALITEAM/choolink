"use client";

import { Select as RadixSelect } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { fieldClass } from "./Input";

export type SelectOption = { value: string; label: string; disabled?: boolean };

type Props = {
  options: readonly SelectOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
  id?: string;
  className?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
};

export function Select({
  options,
  value,
  onValueChange,
  placeholder = "Choose…",
  disabled,
  name,
  id,
  className,
  ...aria
}: Props) {
  return (
    <RadixSelect.Root value={value} onValueChange={onValueChange} disabled={disabled} name={name}>
      <RadixSelect.Trigger
        id={id}
        className={cn(
          fieldClass,
          "flex h-11 items-center justify-between gap-2 text-left data-[placeholder]:text-ink-muted",
          className,
        )}
        {...aria}
      >
        <RadixSelect.Value placeholder={placeholder} />
        <RadixSelect.Icon>
          <ChevronDown size={20} strokeWidth={1.75} aria-hidden className="text-ink-muted" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-72 w-(--radix-select-trigger-width) min-w-36 overflow-hidden rounded-xl border border-line bg-surface-elevated shadow-raised data-[state=open]:animate-pop-in"
        >
          <RadixSelect.Viewport className="p-1">
            {options.map((option) => (
              <RadixSelect.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                className="relative flex h-11 cursor-pointer items-center rounded-lg pr-9 pl-3 text-[15px] text-ink outline-none select-none data-[disabled]:opacity-50 data-[highlighted]:bg-navy-50 data-[state=checked]:font-semibold data-[state=checked]:text-navy"
              >
                <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                <RadixSelect.ItemIndicator className="absolute right-3">
                  <Check size={18} strokeWidth={1.75} aria-hidden />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
