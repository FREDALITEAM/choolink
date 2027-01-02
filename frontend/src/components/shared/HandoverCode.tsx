import { cn } from "@/lib/utils";

type Props = {
  code: string;
  orderNumber?: string | null;
  ready?: boolean;
  className?: string;
};

function displayOrderNumber(value: string): string {
  return /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/, "") : value;
}

/**
 * The customer's always-visible pickup code, with the order number kept distinct.
 * Delivery orders have no collection code.
 */
export function HandoverCode({ code, orderNumber, ready = false, className }: Props) {
  const visibleOrderNumber = orderNumber ? displayOrderNumber(orderNumber) : null;

  return (
    <section
      aria-label={ready ? "Ready to collect" : "Pickup details"}
      className={cn("flex flex-col gap-3", className)}
    >
      <h2 className="text-[18px] leading-6 font-bold text-navy">
        {ready ? "Ready to collect" : "Pickup details"}
      </h2>
      <div className="relative mt-6 rounded-2xl border border-gold-600 bg-gold px-4 pt-8 pb-4 text-brand-navy-deep shadow-card sm:px-5 sm:pb-5">
        {visibleOrderNumber ? (
          <div
            role="group"
            aria-label={`Order number ${visibleOrderNumber}`}
            className="absolute -top-6 right-4 flex size-[4.5rem] flex-col items-center justify-center rounded-full border-2 border-gold bg-brand-navy text-white shadow-raised"
          >
            <span className="text-[8px] leading-3 font-bold tracking-[0.04em] uppercase text-white/75">
              Order no.
            </span>
            <span className="text-[20px] leading-5 font-extrabold tabular-nums">
              {visibleOrderNumber}
            </span>
          </div>
        ) : null}
        <p className="pr-16 text-[12px] leading-4 font-extrabold tracking-[0.12em] uppercase">
          Collection code
        </p>
        <p
          aria-label={`Collection code ${code.split("").join(" ")}`}
          className="collection-code-pulse mt-2 text-center text-[clamp(2rem,11vw,3rem)] leading-[1.1] font-extrabold tracking-[0.12em] whitespace-nowrap tabular-nums"
        >
          {code}
        </p>
        <p className="mt-2 text-center text-[13px] leading-[18px] font-semibold">
          Show this code to the vendor when collecting.
        </p>
      </div>
    </section>
  );
}
