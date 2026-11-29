import { useId } from "react";
import { cn } from "@/lib/utils";

type Props = {
  variant?: "full" | "symbol";
  /** `navy` for light backgrounds, `white` for navy ones. */
  tone?: "navy" | "white";
  /** Accessible name. Pass an empty string when the logo sits beside text that already says "ChooLink". */
  title?: string;
  className?: string;
};

export function LogoSymbol({ tone = "navy", className }: Pick<Props, "tone" | "className">) {
  const meshId = useId().replaceAll(":", "");

  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden
      focusable="false"
      className={cn("size-9 shrink-0 drop-shadow-sm", className)}
    >
      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="19"
        className={tone === "white" ? "fill-navy-700" : "fill-navy"}
      />
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="17"
        fill="none"
        stroke="white"
        strokeOpacity=".1"
        strokeWidth="1.5"
      />
      <circle cx="32" cy="15.5" r="3.5" className="fill-gold" />
      <path d="M32 19v3" fill="none" stroke="#DDAF36" strokeWidth="3" strokeLinecap="round" />
      <path d="M18 35a14 14 0 0 1 28 0H18Z" className="fill-gold" />
      <path
        d="M22 32c2.3-5.1 6-7.5 10-7.5"
        fill="none"
        stroke="white"
        strokeWidth="2.25"
        strokeLinecap="round"
      />
      <defs>
        <pattern id={`${meshId}pattern`} width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 0 4 4M4 0 0 4" fill="none" stroke="#102D59" strokeWidth=".6" opacity=".78" />
        </pattern>
        <clipPath id={`${meshId}dome`}>
          <path d="M18 35a14 14 0 0 1 28 0H18Z" />
        </clipPath>
      </defs>
      <path
        d="M18 35a14 14 0 0 1 28 0H18Z"
        fill={`url(#${meshId}pattern)`}
        clipPath={`url(#${meshId}dome)`}
      />
      <path
        d="M14 37h36M17 39h30c-2.5 3.4-7.8 5-15 5s-12.5-1.6-15-5Z"
        fill="#DDAF36"
        stroke="#DDAF36"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M25 46h14" fill="none" stroke="#DDAF36" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Wordmark({ tone }: { tone: "navy" | "white" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "text-[1.25rem] leading-none font-extrabold tracking-[-0.035em]",
        tone === "white" ? "text-white" : "text-navy",
      )}
    >
      ChooL
      <span className="relative inline-block">
        <span className="sr-only">i</span>
        <span aria-hidden className="before:content-['ı']" />
        <span className="absolute top-[0.08em] left-1/2 size-[0.2em] -translate-x-1/2 rounded-full bg-gold" />
      </span>
      nk
    </span>
  );
}

export function Logo({ variant = "full", tone = "navy", title = "ChooLink", className }: Props) {
  return (
    <span
      role={title ? "img" : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      className={cn("inline-flex items-center gap-2.5", className)}
    >
      <LogoSymbol tone={tone} />
      {variant === "full" ? <Wordmark tone={tone} /> : null}
    </span>
  );
}
