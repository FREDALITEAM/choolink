import { cn } from "@/lib/utils";
import { formatGhs } from "@/lib/format/money";

type Props = {
  /** A GHS string from the API, such as "45.00". */
  value: string | null | undefined;
  /** `feature`: meal cards, with a smaller "GH₵" so the amount stands out. */
  size?: "feature" | "card" | "detail" | "inline";
  className?: string;
};

const SIZE = {
  feature: "text-[18px] leading-6 font-extrabold",
  card: "text-[15px] leading-5 font-bold",
  detail: "text-[20px] leading-6 font-extrabold",
  inline: "text-[15px] leading-[22px] font-semibold",
} as const;

export function Price({ value, size = "inline", className }: Props) {
  const text = formatGhs(value);
  if (size === "feature" && text.includes("GH₵")) {
    const [sign, amount] = text.split("GH₵");
    return (
      <span className={cn("inline-flex items-baseline gap-0.5 text-navy tabular-nums", className)}>
        <span className="text-[12px] leading-4 font-bold">{sign}GH₵</span>
        <span className="text-[18px] leading-6 font-extrabold tracking-[-0.01em]">{amount}</span>
      </span>
    );
  }
  return <span className={cn("text-navy tabular-nums", SIZE[size], className)}>{text}</span>;
}
