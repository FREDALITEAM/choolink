import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { PublicVendorRefundPolicy } from "@/features/vendor/refund-policy/PolicyViews";

export const metadata = { title: "Vendor Refund Policy" };

async function Content({ params }: { params: Promise<{ version: string }> }) {
  const { version } = await params;
  return <PublicVendorRefundPolicy version={version} />;
}

export default function VendorRefundPolicyVersionPage({
  params,
}: {
  params: Promise<{ version: string }>;
}) {
  return (
    <Suspense fallback={<Skeleton className="h-[32rem] rounded-2xl" />}>
      <Content params={params} />
    </Suspense>
  );
}
