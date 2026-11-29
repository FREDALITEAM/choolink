import { Badge } from "@/components/ui/Badge";
import { statusInfo, type StatusKind } from "@/lib/format/status";

type Props = { kind: StatusKind; status: string; className?: string };

/** One mapping from every backend status to a label and tone: `lib/format/status.ts`. */
export function StatusBadge({ kind, status, className }: Props) {
  const { label, tone } = statusInfo(kind, status);
  return (
    <Badge tone={tone} className={className}>
      {label}
    </Badge>
  );
}
