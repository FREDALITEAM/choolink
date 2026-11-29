import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { CommunityReports } from "@/features/admin/community/CommunityViews";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Community reports" };

export default function CommunityReportsPage() {
  return (
    <RequirePermission perm={Permission.COMMUNITY_MODERATE}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <CommunityReports />
      </Suspense>
    </RequirePermission>
  );
}
