import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { CommunityDetail } from "@/features/admin/community/CommunityViews";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Community request" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CommunityDetail id={id} />;
}

export default function CommunityDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <RequirePermission perm={Permission.COMMUNITY_MODERATE}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Content params={params} />
      </Suspense>
    </RequirePermission>
  );
}
