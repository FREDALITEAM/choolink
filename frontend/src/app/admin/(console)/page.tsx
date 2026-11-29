import { RequirePermission } from "@/features/admin/AdminContext";
import { AdminOverview } from "@/features/admin/overview/AdminOverview";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Admin overview" };

export default function AdminOverviewPage() {
  return (
    <RequirePermission perm={Permission.DASHBOARD_VIEW}>
      <AdminOverview />
    </RequirePermission>
  );
}
