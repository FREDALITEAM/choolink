import { Suspense, type ReactNode } from "react";
import { AdminGuard } from "@/features/admin/AdminGuard";
import Loading from "./loading";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <AdminGuard>{children}</AdminGuard>
    </Suspense>
  );
}
