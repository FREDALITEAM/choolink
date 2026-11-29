"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { MeDto } from "@/lib/api/types/auth";
import { hasPermission, type PermissionCode } from "@/lib/auth/permissions";
import { AccessDenied } from "@/components/shared/AccessDenied";

const AdminContext = createContext<MeDto | null>(null);

export function AdminProvider({ me, children }: { me: MeDto; children: ReactNode }) {
  return <AdminContext.Provider value={me}>{children}</AdminContext.Provider>;
}

export function useAdmin(): MeDto {
  const me = useContext(AdminContext);
  if (!me) throw new Error("useAdmin must be used inside the admin console");
  return me;
}

/** Page-level check. The API enforces it too; this only gives a calm explanation instead of a failed request. */
export function RequirePermission({
  perm,
  children,
}: {
  perm: PermissionCode;
  children: ReactNode;
}) {
  const me = useAdmin();
  if (!hasPermission(me.permissions, perm)) {
    return (
      <AccessDenied
        title="You don't have access to this"
        description="Your role doesn't include this part of the console. Ask a super administrator if you need it."
        homeHref="/admin"
        homeLabel="Back to the overview"
      />
    );
  }
  return <>{children}</>;
}
