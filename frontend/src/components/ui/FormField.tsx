import { useId, type ReactNode } from "react";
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
  /** Receives the ids to spread on the control so the label, help and error are wired. */
  children: (control: FieldControlProps) => ReactNode;
};

/** Label above, help below, error in danger with an icon. One place wires the ids. */
export function FormField({ label, help, error, required, hint, className, children }: Props) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, help ? helpId : null].filter(Boolean).join(" ");

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-[13px] leading-[18px] font-semibold text-ink">
        {label}
        {hint ? <span className="ml-1 font-medium text-ink-muted">{hint}</span> : null}
      </label>
      {children({
        id,
        "aria-describedby": describedBy || undefined,
        "aria-invalid": error ? true : undefined,
        "aria-required": required ? true : undefined,
      })}
      {help ? (
        <p id={helpId} className="text-[13px] leading-[18px] font-medium text-ink-muted">
          {help}
        </p>
      ) : null}
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="flex items-start gap-1.5 text-[13px] leading-[18px] font-medium text-danger"
        >
          <AlertCircle size={16} strokeWidth={1.75} aria-hidden className="mt-px shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
