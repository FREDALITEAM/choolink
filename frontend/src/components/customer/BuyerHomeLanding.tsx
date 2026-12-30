"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMe } from "@/features/auth/hooks";

const SESSION_LANDED_KEY = "cl_buyer_landed";

/**
 * Signed-in buyers land on /explore by default on initial launch (while new/guest visitors stay on Home).
 * Once redirected in a session, tapping the Home tab keeps them on Home.
 */
export function BuyerHomeLanding() {
  const router = useRouter();
  const me = useMe();

  useEffect(() => {
    const user = me.data;
    if (!user || user.isAdmin || user.vendors.length > 0) return;
    try {
      if (sessionStorage.getItem(SESSION_LANDED_KEY) === "1") return;
      sessionStorage.setItem(SESSION_LANDED_KEY, "1");
    } catch {
      // If sessionStorage is blocked, avoid trapping the Home tab in a redirect loop.
      return;
    }
    router.replace("/explore");
  }, [me.data, router]);

  return null;
}
