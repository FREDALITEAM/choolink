import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { VendorShell } from "@/components/vendor/VendorShell";
import { VENDOR_COOKIE } from "@/lib/auth/cookies";
import { getMe } from "@/lib/auth/server";
import { VendorCookieSync } from "./VendorCookieSync";
import { VendorProvider } from "./VendorContext";

/**
 * Server guard for the vendor workspace: a signed-in person with at least one vendor membership. The API checks again
 * on every call; this only decides what to show.
 */
export async function VendorGuard({ children }: { children: ReactNode }) {
  const me = await getMe();
  if (!me) redirect("/login?next=%2Fvendor");

  // No workspace yet: the way in is the vendor application.
  if (me.vendors.length === 0) redirect("/vendor/apply");

  const saved = (await cookies()).get(VENDOR_COOKIE)?.value;
  const chosen = me.vendors.find((vendor) => vendor.id === saved);
  const active = chosen ?? me.vendors[0];

  return (
    <VendorProvider value={{ vendors: me.vendors, active }}>
      {chosen ? null : <VendorCookieSync vendorId={active.id} />}
      <VendorShell>{children}</VendorShell>
    </VendorProvider>
  );
}
