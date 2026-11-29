import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { CategoriesView } from "@/features/admin/catalogue/CategoriesView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Categories" };

export default function CategoriesViewPage() {
  return (
    <RequirePermission perm={Permission.CATALOG_MANAGE}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <CategoriesView />
      </Suspense>
    </RequirePermission>
  );
}
