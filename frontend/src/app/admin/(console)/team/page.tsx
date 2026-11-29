import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { TeamView } from "@/features/admin/team/TeamView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Team" };

export default function TeamViewPage() {
  return (
    <RequirePermission perm={Permission.STAFF_MANAGE}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <TeamView />
      </Suspense>
    </RequirePermission>
  );
}
