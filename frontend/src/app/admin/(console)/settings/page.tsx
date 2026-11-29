import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { SettingsView } from "@/features/admin/system/SettingsView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Settings" };

export default function SettingsViewPage() {
  return (
    <RequirePermission perm={Permission.SETTINGS_MANAGE}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <SettingsView />
      </Suspense>
    </RequirePermission>
  );
}
