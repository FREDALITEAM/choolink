import { Separator as RadixSeparator } from "radix-ui";
import { cn } from "@/lib/utils";

type Props = { orientation?: "horizontal" | "vertical"; className?: string };

export function Separator({ orientation = "horizontal", className }: Props) {
  return (
    <RadixSeparator.Root
      decorative
      orientation={orientation}
      className={cn(
        "shrink-0 bg-line",
        orientation === "horizontal" ? "h-px w-full" : "h-full w-px",
        className,
      )}
    />
  );
}
