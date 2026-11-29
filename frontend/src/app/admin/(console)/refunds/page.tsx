import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { RefundsList } from "@/features/admin/payments/PaymentsViews";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Refunds" };

export default function RefundsListPage() {
  return (
    <RequirePermission perm={Permission.PAYMENTS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <RefundsList />
      </Suspense>
    </RequirePermission>
  );
}
