import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";

type Props = {
  label: string;
  /** Already formatted, for example with formatGhs(). Leave undefined with `loading`. */
  value?: string;
  /** The period it covers, for example "Today". */
  caption?: string;
  loading?: boolean;
  className?: string;
};

/** A KPI. No sparkline: only draw a trend when the API returns a real series. */
export function StatCard({ label, value, caption, loading, className }: Props) {
  return (
    <Card className={cn("flex flex-col gap-1 p-4", className)}>
      <p className="text-[13px] leading-[18px] font-semibold text-ink-muted">{label}</p>
      {loading ? (
        <Skeleton className="my-1 h-8 w-24" />
      ) : (
        <p className="text-[28px] leading-8 font-extrabold text-navy tabular-nums">{value}</p>
      )}
      {caption ? (
        <p className="text-[13px] leading-[18px] font-medium text-ink-muted">{caption}</p>
      ) : null}
    </Card>
  );
}
