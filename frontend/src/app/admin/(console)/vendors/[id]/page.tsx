import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RequirePermission } from "@/features/admin/AdminContext";
import { VendorReview } from "@/features/admin/vendors/VendorReview";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Vendor" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VendorReview id={id} />;
}

export default function VendorReviewPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <RequirePermission perm={Permission.VENDORS_VIEW}>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Content params={params} />
      </Suspense>
    </RequirePermission>
  );
}
