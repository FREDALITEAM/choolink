import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { VendorRefundPolicyView } from "@/features/admin/system/VendorRefundPolicyView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Vendor refund policy" };

export default function VendorRefundPolicyAdminPage() {
  return (
    <RequirePermission perm={Permission.VENDORS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <VendorRefundPolicyView />
      </Suspense>
    </RequirePermission>
  );
}
