import { Clock3 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { statusInfo, type StatusKind } from "@/lib/format/status";

type Props = {
  kind: StatusKind;
  status: string;
  timedOut?: boolean;
  statusLabel?: string | null;
  className?: string;
};

/** One mapping from every backend status to a label and tone: `lib/format/status.ts`. */
export function StatusBadge({ kind, status, timedOut, statusLabel, className }: Props) {
  const timedOutOrder =
    kind === "order" &&
    timedOut === true &&
    (status === "AWAITING_ACCEPTANCE" || status === "REJECTED");
  const { label, tone } = timedOutOrder
    ? { label: statusLabel ?? "Time up", tone: "danger" as const }
    : statusInfo(kind, status);
  return (
    <Badge tone={tone} className={className}>
      {timedOutOrder ? <Clock3 size={12} strokeWidth={2} aria-hidden /> : null}
      {label}
    </Badge>
  );
}
