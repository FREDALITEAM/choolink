"use client";

import { useState } from "react";
import { Copy, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { FormAlert } from "@/components/ui/FormAlert";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import { errorMessage } from "@/lib/api/errors";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { cn } from "@/lib/utils";
import type { PrivateVendorDto } from "@/lib/api/types/vendor";
import type { HourRangeDto } from "@/lib/format/hours";
import { useVendor } from "../VendorContext";
import { useSetHours } from "../hooks";

const DAYS = [
  [1, "Monday"],
  [2, "Tuesday"],
  [3, "Wednesday"],
  [4, "Thursday"],
  [5, "Friday"],
  [6, "Saturday"],
  [0, "Sunday"],
] as const;
const MAX_RANGES = 4;

type Range = { opensAt: string; closesAt: string };
type Week = Record<number, Range[]>;

function toWeek(hours: readonly HourRangeDto[]): Week {
  const week: Week = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (const h of [...hours].sort((a, b) => a.opensAt.localeCompare(b.opensAt))) {
    week[h.dayOfWeek]?.push({ opensAt: h.opensAt, closesAt: h.closesAt });
  }
  return week;
}

function toList(week: Week): HourRangeDto[] {
  return DAYS.flatMap(([day]) => week[day].map((r) => ({ dayOfWeek: day, ...r })));
}

/** Mirrors setHours() in vendor.controller.ts: closing after opening, ranges on one day must not overlap. */
function problems(week: Week): Record<number, string> {
  const out: Record<number, string> = {};
  for (const [day] of DAYS) {
    const ranges = [...week[day]].sort((a, b) => a.opensAt.localeCompare(b.opensAt));
    if (ranges.some((r) => !r.opensAt || !r.closesAt)) out[day] = "Fill in both times.";
    else if (ranges.some((r) => r.closesAt <= r.opensAt))
      out[day] = "Closing time must be after opening time (hours can't run past midnight).";
    else if (ranges.some((r, i) => i > 0 && r.opensAt < ranges[i - 1].closesAt))
      out[day] = "These hours overlap.";
  }
  return out;
}

/** Weekly opening hours: a switch per day, up to four ranges a day (for a break). Closed days have no hours. */
export function HoursEditor({ vendor, readOnly }: { vendor: PrivateVendorDto; readOnly: boolean }) {
  const { active } = useVendor();
  const save = useSetHours(active.id);
  const [week, setWeek] = useState<Week>(() => toWeek(vendor.hours));
  const [savedWeek, setSavedWeek] = useState<Week>(() => toWeek(vendor.hours));
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const issues = problems(week);
  const dirty = JSON.stringify(toList(week)) !== JSON.stringify(toList(savedWeek));
  const guard = useUnsavedChanges(dirty && !readOnly);
  const now = useNowMinute();
  // Ghana time is UTC all year, so the UTC weekday is the local one.
  const today = now === null ? null : new Date(now).getUTCDay();

  function update(day: number, ranges: Range[]) {
    setWeek((current) => ({ ...current, [day]: ranges }));
  }

  function copyToAll(from: number) {
    setWeek((current) => {
      const next = { ...current };
      for (const [day] of DAYS) next[day] = current[from].map((r) => ({ ...r }));
      return next;
    });
  }

  async function submit() {
    setShowErrors(true);
    if (Object.keys(issues).length > 0) return;
    setError(null);
    try {
      const saved = await save.mutateAsync(toList(week));
      const nextWeek = toWeek(saved.hours);
      setWeek(nextWeek);
      setSavedWeek(nextWeek);
      setShowErrors(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {vendor.hours.length === 0 ? (
        <FormAlert tone="info">
          No hours yet. While none are set, &ldquo;Follow my opening hours&rdquo; counts as always
          open.
        </FormAlert>
      ) : null}
      {error ? <FormAlert>{error}</FormAlert> : null}
      <ul className="flex flex-col gap-2">
        {DAYS.map(([day, name]) => {
          const ranges = week[day];
          const open = ranges.length > 0;
          const isToday = today === day;
          return (
            <li
              key={day}
              className={cn(
                "flex flex-col gap-3 rounded-xl border p-3 transition-colors sm:flex-row sm:items-start sm:gap-4",
                open ? "border-line bg-white" : "border-transparent bg-canvas",
                isToday && "border-gold/60 ring-1 ring-gold/30",
              )}
            >
              <div className="flex min-w-0 items-center justify-between gap-3 sm:w-64 sm:shrink-0 sm:pt-2">
                <span className="flex min-w-0 items-center gap-2 text-[15px] font-semibold whitespace-nowrap text-navy">
                  {name}
                  {isToday ? (
                    <span className="rounded-full bg-gold-100 px-2 py-0.5 text-[11px] font-bold tracking-wide text-gold-600 uppercase">
                      Today
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-[13px] font-semibold whitespace-nowrap text-ink-muted">
                  <span aria-hidden>{open ? "Open" : "Closed"}</span>
                  <Switch
                    checked={open}
                    disabled={readOnly}
                    aria-label={`Open on ${name}`}
                    onCheckedChange={(checked) =>
                      update(day, checked ? [{ opensAt: "08:00", closesAt: "20:00" }] : [])
                    }
                  />
                </span>
              </div>
              {open ? (
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  {ranges.map((range, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <Input
                        type="time"
                        step={60}
                        aria-label={`${name} opens`}
                        className="min-w-0 flex-1 px-2.5 sm:w-36 sm:flex-none sm:px-3"
                        value={range.opensAt}
                        onChange={(event) =>
                          update(
                            day,
                            ranges.map((r, i) =>
                              i === index ? { ...r, opensAt: event.target.value } : r,
                            ),
                          )
                        }
                      />
                      <span aria-hidden className="text-[13px] font-semibold text-ink-muted">
                        to
                      </span>
                      <Input
                        type="time"
                        step={60}
                        aria-label={`${name} closes`}
                        className="min-w-0 flex-1 px-2.5 sm:w-36 sm:flex-none sm:px-3"
                        value={range.closesAt}
                        onChange={(event) =>
                          update(
                            day,
                            ranges.map((r, i) =>
                              i === index ? { ...r, closesAt: event.target.value } : r,
                            ),
                          )
                        }
                      />
                      {ranges.length > 1 ? (
                        <IconButton
                          label={`Remove ${name} hours ${index + 1}`}
                          onClick={() =>
                            update(
                              day,
                              ranges.filter((_, i) => i !== index),
                            )
                          }
                        >
                          <X size={18} strokeWidth={1.75} />
                        </IconButton>
                      ) : null}
                    </div>
                  ))}
                  {showErrors && issues[day] ? (
                    <p
                      role="alert"
                      className="text-[13px] leading-[18px] font-semibold text-danger"
                    >
                      {issues[day]}
                    </p>
                  ) : null}
                  {readOnly ? null : (
                    <div className="flex flex-wrap gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={ranges.length >= MAX_RANGES}
                        onClick={() => {
                          const last = ranges.at(-1);
                          update(day, [
                            ...ranges,
                            { opensAt: last?.closesAt ?? "08:00", closesAt: "" },
                          ]);
                        }}
                      >
                        <Plus size={16} strokeWidth={2} aria-hidden />
                        Add a break
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => copyToAll(day)}>
                        <Copy size={16} strokeWidth={1.75} aria-hidden />
                        Copy to every day
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[14px] text-ink-muted sm:pt-3">Closed all day</p>
              )}
            </li>
          );
        })}
      </ul>
      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <NetworkButton
            onClick={() => void submit()}
            disabled={!dirty}
            loading={save.isPending}
            loadingLabel="Saving…"
          >
            Save opening hours
          </NetworkButton>
          {dirty ? (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setWeek(savedWeek);
                  setShowErrors(false);
                  setError(null);
                }}
                disabled={save.isPending}
              >
                Discard changes
              </Button>
              <span className="text-[13px] font-semibold text-warning">Unsaved changes</span>
            </>
          ) : null}
        </div>
      )}
      {guard}
    </div>
  );
}
