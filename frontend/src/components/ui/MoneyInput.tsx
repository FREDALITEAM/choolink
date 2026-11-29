import type { ChangeEvent, InputHTMLAttributes, Ref } from "react";
import { Input } from "./Input";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode"> & {
  ref?: Ref<HTMLInputElement>;
};

/** Keeps digits and one dot, at most two decimals. Convert with `toMoneyString` before sending. */
export function sanitiseMoneyText(text: string): string {
  const cleaned = text.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  if (dot === -1) return cleaned;
  return `${cleaned.slice(0, dot + 1)}${cleaned
    .slice(dot + 1)
    .replace(/\./g, "")
    .slice(0, 2)}`;
}

export function MoneyInput({ onChange, placeholder = "0.00", ...props }: Props) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    event.target.value = sanitiseMoneyText(event.target.value);
    onChange?.(event);
  }

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      prefix="GH₵"
      className="pl-12 tabular-nums"
      placeholder={placeholder}
      onChange={handleChange}
      {...props}
    />
  );
}

/** A percentage typed as people say it (10 = 10%, 7.5 = 7.5%), at most two decimals, with a "%" after the number. */
export function PercentInput({ onChange, placeholder = "0", ...props }: Props) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    event.target.value = sanitiseMoneyText(event.target.value);
    onChange?.(event);
  }

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      suffix="%"
      className="tabular-nums"
      placeholder={placeholder}
      onChange={handleChange}
      {...props}
    />
  );
}
