import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { AdminOrderView } from "@/features/admin/orders/AdminOrderView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Order" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminOrderView id={id} />;
}

export default function AdminOrderViewPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <RequirePermission perm={Permission.ORDERS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Content params={params} />
      </Suspense>
    </RequirePermission>
  );
}
