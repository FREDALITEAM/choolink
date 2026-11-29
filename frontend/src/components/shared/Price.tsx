import { cn } from "@/lib/utils";
import { formatGhs } from "@/lib/format/money";

type Props = {
  /** A GHS string from the API, such as "45.00". */
  value: string | null | undefined;
  size?: "card" | "detail" | "inline";
  className?: string;
};

const SIZE = {
  card: "text-[15px] leading-5 font-bold",
  detail: "text-[20px] leading-6 font-extrabold",
  inline: "text-[15px] leading-[22px] font-semibold",
} as const;

export function Price({ value, size = "inline", className }: Props) {
  return (
    <span className={cn("text-navy tabular-nums", SIZE[size], className)}>{formatGhs(value)}</span>
  );
}
