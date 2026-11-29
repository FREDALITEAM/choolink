import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { VendorsList } from "@/features/admin/vendors/VendorsList";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Vendors" };

export default function VendorsListPage() {
  return (
    <RequirePermission perm={Permission.VENDORS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <VendorsList />
      </Suspense>
    </RequirePermission>
  );
}
