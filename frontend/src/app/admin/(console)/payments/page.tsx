import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { PaymentsList } from "@/features/admin/payments/PaymentsViews";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Payments" };

export default function PaymentsListPage() {
  return (
    <RequirePermission perm={Permission.PAYMENTS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <PaymentsList />
      </Suspense>
    </RequirePermission>
  );
}
