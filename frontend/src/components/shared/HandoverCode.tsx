import { cn } from "@/lib/utils";

type Props = { code: string; className?: string };

/**
 * The pickup collection code: two large digits in a navy card. There is no copy button on purpose: the customer says or
 * shows it at the counter. Delivery orders have no code.
 */
export function HandoverCode({ code, className }: Props) {
  return (
    <section
      aria-label="Collection code"
      className={cn("rounded-xl bg-navy p-5 text-center text-white", className)}
    >
      <p className="text-[13px] leading-[18px] font-semibold text-white/80">Your collection code</p>
      <p className="py-2 text-[56px] leading-[64px] font-extrabold tracking-[0.25em] text-white tabular-nums">
        <span className="sr-only">{code.split("").join(" ")}</span>
        <span aria-hidden>{code}</span>
      </p>
      <p className="text-[13px] leading-[18px] font-medium text-gold">
        Tell the vendor this code when you collect your food.
      </p>
    </section>
  );
}
