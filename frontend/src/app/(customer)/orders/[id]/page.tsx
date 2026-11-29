import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { OrderView } from "@/features/orders/OrderView";

export const metadata = { title: "Order" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderView id={id} />;
}

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-64 w-full max-w-2xl rounded-xl" />}>
      <Content params={params} />
    </Suspense>
  );
}
