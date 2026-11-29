import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { VendorsView } from "@/features/marketplace/VendorsView";

export const metadata = {
  title: "Vendors",
  description: "Find a ChooLink vendor near you.",
};

export default function VendorsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <VendorsView />
    </Suspense>
  );
}
