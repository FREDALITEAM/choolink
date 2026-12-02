import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  tone?: "error" | "info" | "success";
  children: ReactNode;
  className?: string;
};

const STYLES = {
  error: { box: "border-danger/30 bg-danger-50 text-danger", Icon: AlertCircle },
  info: { box: "border-info/30 bg-info-50 text-info", Icon: Info },
  success: { box: "border-success/30 bg-success-50 text-success", Icon: CheckCircle2 },
} as const;

/** A message about the whole form (for example a wrong password), announced to screen readers when it appears. */
export function FormAlert({ tone = "error", children, className }: Props) {
  const { box, Icon } = STYLES[tone];
  const alertRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (tone !== "error" || !alertRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      alertRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [tone]);

  return (
    <div
      ref={alertRef}
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex scroll-mt-24 scroll-mb-32 items-start gap-2 rounded-lg border px-3 py-2.5 text-[15px] leading-[22px] font-medium",
        box,
        className,
      )}
    >
      <Icon size={20} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
      <div className="flex-1 text-ink">{children}</div>
    </div>
  );
}
