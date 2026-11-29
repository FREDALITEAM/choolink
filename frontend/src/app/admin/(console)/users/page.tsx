import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { UsersList } from "@/features/admin/users/UsersViews";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Users" };

export default function UsersListPage() {
  return (
    <RequirePermission perm={Permission.USERS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <UsersList />
      </Suspense>
    </RequirePermission>
  );
}
