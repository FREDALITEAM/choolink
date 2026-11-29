import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { PromotionsView } from "@/features/admin/catalogue/PromotionsView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Promotions" };

export default function PromotionsViewPage() {
  return (
    <RequirePermission perm={Permission.CATALOG_MANAGE}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <PromotionsView />
      </Suspense>
    </RequirePermission>
  );
}
