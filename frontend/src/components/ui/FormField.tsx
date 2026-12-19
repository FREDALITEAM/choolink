import { useEffect, useId, useRef, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export type FieldControlProps = {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  "aria-required"?: true;
};

type Props = {
  label: string;
  help?: string;
  error?: string;
  required?: boolean;
  /** Shown after the label, for example "(optional)". */
  hint?: string;
  className?: string;
  labelClassName?: string;
  /** Receives the ids to spread on the control so the label, help and error are wired. */
  children: (control: FieldControlProps) => ReactNode;
};

/** Label above, help below, error in danger with an icon. One place wires the ids. */
export function FormField({
  label,
  help,
  error,
  required,
  hint,
  className,
  labelClassName,
  children,
}: Props) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const errorRef = useRef<HTMLParagraphElement>(null);
  const describedBy = [error ? errorId : null, help ? helpId : null].filter(Boolean).join(" ");

  useEffect(() => {
    const element = errorRef.current;
    if (!error || !element) return;
    const frame = window.requestAnimationFrame(() => {
      const firstError = Array.from(
        document.querySelectorAll<HTMLElement>("[data-form-field-error]"),
      ).find((candidate) => candidate.getClientRects().length > 0);
      if (firstError !== element) return;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [error]);

  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label
        htmlFor={id}
        className={cn("text-[13px] leading-[18px] font-semibold text-ink", labelClassName)}
      >
        {label}
        {hint ? <span className="ml-1 font-medium text-ink-muted">{hint}</span> : null}
      </label>
      {help ? (
        <p id={helpId} className="text-[13px] leading-[18px] font-medium text-ink-muted">
          {help}
        </p>
      ) : null}
      {children({
        id,
        "aria-describedby": describedBy || undefined,
        "aria-invalid": error ? true : undefined,
        "aria-required": required ? true : undefined,
      })}
      {error ? (
        <p
          ref={errorRef}
          id={errorId}
          role="alert"
          data-form-field-error
          className="flex scroll-mt-24 scroll-mb-32 items-start gap-1.5 text-[13px] leading-[18px] font-medium text-danger"
        >
          <AlertCircle size={16} strokeWidth={1.75} aria-hidden className="mt-px shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
