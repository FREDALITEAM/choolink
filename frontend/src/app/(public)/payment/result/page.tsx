import { Suspense } from "react";
import { Cloche } from "@/components/ui/Cloche";
import { PaymentResultFromQuery } from "@/features/orders/PaymentResultFromQuery";

export const metadata = { title: "Payment", robots: { index: false } };

export default function PaymentResultPage() {
  return (
    <Suspense fallback={<Cloche label="Confirming your payment…" size="lg" className="my-12" />}>
      <PaymentResultFromQuery />
    </Suspense>
  );
}
