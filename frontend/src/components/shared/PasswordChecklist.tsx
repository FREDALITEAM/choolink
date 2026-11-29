import { Check, Circle } from "lucide-react";
import { passwordChecks, type PasswordLevel } from "@/features/auth/password";
import { cn } from "@/lib/utils";

type Props = { password: string; level: PasswordLevel; className?: string };

/** The password rules, ticked off live as the person types. */
export function PasswordChecklist({ password, level, className }: Props) {
  return (
    <ul aria-label="Password rules" className={cn("grid gap-1 sm:grid-cols-2", className)}>
      {passwordChecks(password, level).map((check) => (
        <li
          key={check.id}
          className={cn(
            "flex items-center gap-2 text-[13px] leading-[18px] font-medium",
            check.met ? "text-success" : "text-ink-muted",
          )}
        >
          {check.met ? (
            <Check size={16} strokeWidth={2.5} aria-hidden />
          ) : (
            <Circle size={16} strokeWidth={1.75} aria-hidden />
          )}
          {check.label}
          <span className="sr-only">{check.met ? ", done" : ", not yet"}</span>
        </li>
      ))}
    </ul>
  );
}
