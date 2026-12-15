import { ReliabilityView } from "@/features/admin/reliability/ReliabilityView";
import { RequirePermission } from "@/features/admin/AdminContext";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Vendor reliability" };

export default function AdminReliabilityPage() {
  return (
    <RequirePermission perm={Permission.VENDORS_VIEW}>
      <ReliabilityView />
    </RequirePermission>
  );
}
