import { Skeleton } from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className="flex flex-col gap-4 rounded-xl border border-line bg-white p-5"
    >
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-11" />
      <Skeleton className="h-11" />
      <Skeleton className="h-13" />
    </div>
  );
}
