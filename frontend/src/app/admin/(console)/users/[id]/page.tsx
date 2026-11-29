import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { UserDetail } from "@/features/admin/users/UsersViews";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "User" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <UserDetail id={id} />;
}

export default function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <RequirePermission perm={Permission.USERS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Content params={params} />
      </Suspense>
    </RequirePermission>
  );
}
