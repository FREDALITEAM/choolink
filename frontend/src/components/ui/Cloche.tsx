import { cn } from "@/lib/utils";

type Props = {
  /** The honest status line shown beside the cloche, for example "Confirming your payment…". */
  label: string;
  className?: string;
  size?: "md" | "lg";
};

/**
 * The signature loader: a serving cloche whose lid lifts and settles. Use it only for meaningful waits (confirming a
 * payment, creating a Pay for Me link, placing an order). Under reduced motion the lid stays still and the text remains.
 */
export function Cloche({ label, className, size = "md" }: Props) {
  return (
    <div role="status" className={cn("flex flex-col items-center gap-3 text-center", className)}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden
        className={cn(size === "lg" ? "size-20" : "size-14", "text-navy")}
      >
        <g className="animate-lid">
          <path d="M10 38a22 22 0 0 1 44 0Z" className="fill-navy" />
          <circle cx="32" cy="12" r="3.5" className="fill-gold" />
        </g>
        <rect x="6" y="41" width="52" height="4" rx="2" className="fill-gold" />
      </svg>
      <p className="text-[15px] leading-[22px] font-semibold text-navy">{label}</p>
    </div>
  );
}
