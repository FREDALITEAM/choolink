import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { BalancesView } from "@/features/admin/payments/PaymentsViews";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Vendors who owe" };

export default function VendorBalancesPage() {
  return (
    <RequirePermission perm={Permission.PAYMENTS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <BalancesView />
      </Suspense>
    </RequirePermission>
  );
}
