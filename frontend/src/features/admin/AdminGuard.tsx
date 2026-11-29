import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin/AdminShell";
import { AccessDenied } from "@/components/shared/AccessDenied";
import { CenteredShell } from "@/components/shared/CenteredShell";
import { getMe } from "@/lib/auth/server";
import { AdminProvider } from "./AdminContext";

/** Server guard for the admin console. Individual pages check their own permission with `RequirePermission`. */
export async function AdminGuard({ children }: { children: ReactNode }) {
  const me = await getMe();
  if (!me) redirect("/login?next=%2Fadmin");

  if (!me.isAdmin) {
    return (
      <CenteredShell>
        <AccessDenied
          title="You don't have access to the admin console"
          description="This area is for the ChooLink team. Your account works as usual everywhere else."
        />
      </CenteredShell>
    );
  }

  return (
    <AdminProvider me={me}>
      <AdminShell>{children}</AdminShell>
    </AdminProvider>
  );
}
