import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { RefundDetail } from "@/features/admin/payments/RefundDetail";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Refund" };

export default async function RefundDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission perm={Permission.PAYMENTS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <RefundDetail id={id} />
      </Suspense>
    </RequirePermission>
  );
}
