import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { OrdersView } from "@/features/orders/OrdersView";

export const metadata = { title: "Orders" };

export default function OrdersPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-64 w-full max-w-2xl rounded-xl" />}>
      <OrdersView />
    </Suspense>
  );
}
