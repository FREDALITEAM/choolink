import { Suspense } from "react";
import { ExploreView } from "@/features/marketplace/ExploreView";
import { Skeleton } from "@/components/ui/Skeleton";

export const metadata = {
  title: "Explore meals",
  description:
    "Browse meals from every ChooLink vendor. Filter by price, category, pickup or delivery.",
};

export default function ExplorePage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <ExploreView title="Explore" />
    </Suspense>
  );
}
