import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { ReportsView } from "@/features/admin/system/ReportsView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Reports" };

export default function ReportsViewPage() {
  return (
    <RequirePermission perm={Permission.REPORTS_EXPORT}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <ReportsView />
      </Suspense>
    </RequirePermission>
  );
}
