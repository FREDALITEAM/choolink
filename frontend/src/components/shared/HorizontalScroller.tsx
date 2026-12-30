"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { cn } from "@/lib/utils";

type Props = {
  children: ReactNode;
  /** Names the scrolling region for screen readers, for example "Trending meals". */
  label: string;
  className?: string;
};

/** A snap-scrolling row. Arrow buttons appear from 768px up; touch and keyboard scrolling work everywhere. */
export function HorizontalScroller({ children, label, className }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const start = el.scrollLeft <= 4;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
    setEdges((current) =>
      current.start === start && current.end === end ? current : { start, end },
    );
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  function scrollBy(direction: 1 | -1) {
    const el = scroller.current;
    el?.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: "smooth" });
  }

  // the arrows sit in their own columns beside the row (never over it), and only when the row overflows
  const overflows = !(edges.start && edges.end);

  return (
    <div className={cn("group/scroller md:flex md:items-center md:gap-2", className)}>
      {overflows ? (
        <IconButton
          label="Scroll back"
          variant="outline"
          round
          disabled={edges.start}
          onClick={() => scrollBy(-1)}
          className="hidden shadow-card md:inline-flex"
        >
          <ChevronLeft size={20} strokeWidth={1.75} aria-hidden />
        </IconButton>
      ) : null}
      <div
        ref={scroller}
        role="region"
        aria-label={label}
        tabIndex={0}
        onScroll={measure}
        className="-mx-4 flex snap-x snap-mandatory touch-pan-x overscroll-x-contain [scrollbar-width:none] gap-3 overflow-x-auto px-4 pb-1 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none md:mx-0 md:min-w-0 md:flex-1 md:px-1 [&::-webkit-scrollbar]:hidden [&>*]:snap-start"
      >
        {children}
      </div>
      {overflows ? (
        <IconButton
          label="Scroll forward"
          variant="outline"
          round
          disabled={edges.end}
          onClick={() => scrollBy(1)}
          className="hidden shadow-card md:inline-flex"
        >
          <ChevronRight size={20} strokeWidth={1.75} aria-hidden />
        </IconButton>
      ) : null}
    </div>
  );
}
