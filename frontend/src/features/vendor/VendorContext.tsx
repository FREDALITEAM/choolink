"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { VendorMembershipDto } from "@/lib/api/types/auth";

type VendorContextValue = {
  vendors: VendorMembershipDto[];
  /** The workspace the API calls are made for (sent as X-Vendor-Id through the cl_vendor cookie). */
  active: VendorMembershipDto;
};

const VendorContext = createContext<VendorContextValue | null>(null);

export function VendorProvider({
  value,
  children,
}: {
  value: VendorContextValue;
  children: ReactNode;
}) {
  return <VendorContext.Provider value={value}>{children}</VendorContext.Provider>;
}

export function useVendor(): VendorContextValue {
  const value = useContext(VendorContext);
  if (!value) throw new Error("useVendor must be used inside the vendor workspace");
  return value;
}
