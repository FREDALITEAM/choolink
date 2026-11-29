import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { AuditView } from "@/features/admin/system/AuditView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Audit log" };

export default function AuditViewPage() {
  return (
    <RequirePermission perm={Permission.AUDIT_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <AuditView />
      </Suspense>
    </RequirePermission>
  );
}
