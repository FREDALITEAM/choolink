import { OrderNumber } from "@/components/shared/OrderNumber";
import { cn } from "@/lib/utils";

type Props = {
  code: string;
  orderNumber?: string | null;
  orderNumberDate?: string | null;
  reference?: string;
  ready?: boolean;
  className?: string;
};

/**
 * The customer's pickup number and collection code. Delivery orders have no code.
 */
export function HandoverCode({
  code,
  orderNumber,
  orderNumberDate,
  reference,
  ready = false,
  className,
}: Props) {
  return (
    <section
      aria-label={ready ? "Collect your food" : "Collection code"}
      className={cn("flex flex-col gap-4 rounded-xl bg-brand-navy p-5 text-white", className)}
    >
      <h2 className="text-[18px] leading-6 font-bold text-white">
        {ready ? "Collect your food" : "Your collection code"}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {orderNumber && reference ? (
          <div className="flex min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 p-3 text-center">
            <p className="text-[13px] leading-[18px] font-semibold text-white/80">
              Order number {orderNumber}
            </p>
            <OrderNumber
              orderNumber={orderNumber}
              orderNumberDate={orderNumberDate}
              reference={reference}
              size="lg"
              tone="dark"
            />
          </div>
        ) : null}
        <div className="flex min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 p-3 text-center">
          <p className="text-[13px] leading-[18px] font-semibold text-white/80">
            Collection code {code.split("").join(" ")}
          </p>
          <p
            aria-hidden
            className="text-[48px] leading-[56px] font-extrabold tracking-[0.25em] text-white tabular-nums"
          >
            {code}
          </p>
        </div>
      </div>
      <p className="text-center text-[13px] leading-[18px] font-medium text-gold">
        Tell the vendor your order number and give your code when collecting.
      </p>
    </section>
  );
}
