import { Suspense, type ReactNode } from "react";
import { VendorGuard } from "@/features/vendor/VendorGuard";
import Loading from "./loading";

export default function VendorLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <VendorGuard>{children}</VendorGuard>
    </Suspense>
  );
}
