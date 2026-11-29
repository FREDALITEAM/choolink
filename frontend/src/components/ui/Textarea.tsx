import type { Ref, TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { fieldClass } from "./Input";

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> };

export function Textarea({ className, rows = 4, ref, ...props }: Props) {
  return (
    <textarea ref={ref} rows={rows} className={cn(fieldClass, "py-2.5", className)} {...props} />
  );
}
