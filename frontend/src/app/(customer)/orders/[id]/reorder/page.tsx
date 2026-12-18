import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { ReorderView } from "@/features/orders/ReorderView";

export const metadata = { title: "Order again" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReorderView key={id} orderId={id} />;
}

export default function ReorderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-80 w-full max-w-3xl rounded-2xl" />}>
      <Content params={params} />
    </Suspense>
  );
}
