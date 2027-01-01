import { RequirePermission } from "@/features/admin/AdminContext";
import { SettingsApprovalsView } from "@/features/admin/system/SettingsApprovalsView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Settings approvals" };

export default function SettingsApprovalsPage() {
  return <RequirePermission perm={Permission.SETTINGS_MANAGE}><SettingsApprovalsView /></RequirePermission>;
}
