import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { VendorOrderView } from "@/features/vendor/orders/VendorOrderView";

export const metadata = { title: "Order" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VendorOrderView id={id} />;
}

export default function VendorOrderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-64 w-full max-w-2xl rounded-xl" />}>
      <Content params={params} />
    </Suspense>
  );
}
