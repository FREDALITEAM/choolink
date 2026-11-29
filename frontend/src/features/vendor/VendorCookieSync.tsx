"use client";

import { useEffect } from "react";
import { sessionApi } from "@/lib/api/client";

/** Saves the active workspace as the `cl_vendor` cookie when the server had to choose one for the person. */
export function VendorCookieSync({ vendorId }: { vendorId: string }) {
  useEffect(() => {
    void sessionApi.post("vendor", { body: { vendorId } }).catch(() => undefined);
  }, [vendorId]);
  return null;
}
