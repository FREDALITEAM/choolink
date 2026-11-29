import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { OrdersList } from "@/features/admin/orders/OrdersList";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Orders" };

export default function OrdersListPage() {
  return (
    <RequirePermission perm={Permission.ORDERS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <OrdersList />
      </Suspense>
    </RequirePermission>
  );
}
