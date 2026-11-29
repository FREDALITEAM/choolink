import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { CheckoutView } from "@/features/checkout/CheckoutView";

export const metadata = { title: "Checkout" };

export default function CheckoutPage() {
  return (
    // the view reads ?buy=now&mode=… (a meal bought straight away), which needs a boundary
    <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
      <CheckoutView />
    </Suspense>
  );
}
