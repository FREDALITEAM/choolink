"use client";

import { useState } from "react";
import { Copy, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { FormAlert } from "@/components/ui/FormAlert";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { errorMessage } from "@/lib/api/errors";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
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

/** Weekly opening hours: closed days have no hours; up to four ranges a day (for a lunch break). */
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
      <ul className="flex flex-col divide-y divide-line">
        {DAYS.map(([day, name]) => {
          const ranges = week[day];
          return (
            <li key={day} className="flex flex-col gap-2 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-semibold text-navy">{name}</span>
                {ranges.length === 0 ? (
                  <span className="text-[15px] text-ink-muted">Closed</span>
                ) : null}
              </div>
              {ranges.map((range, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input
                    type="time"
                    step={60}
                    aria-label={`${name} opens`}
                    className="w-32"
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
                  <span aria-hidden>to</span>
                  <Input
                    type="time"
                    step={60}
                    aria-label={`${name} closes`}
                    className="w-32"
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
                </div>
              ))}
              {showErrors && issues[day] ? (
                <p role="alert" className="text-[13px] leading-[18px] font-semibold text-danger">
                  {issues[day]}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={ranges.length >= MAX_RANGES}
                  onClick={() => {
                    const last = ranges.at(-1);
                    update(day, [
                      ...ranges,
                      last
                        ? { opensAt: last.closesAt, closesAt: "" }
                        : { opensAt: "08:00", closesAt: "20:00" },
                    ]);
                  }}
                >
                  <Plus size={16} strokeWidth={2} aria-hidden />
                  {ranges.length === 0 ? `Open on ${name}` : "Add hours"}
                </Button>
                {ranges.length > 0 ? (
                  <Button variant="ghost" size="sm" onClick={() => copyToAll(day)}>
                    <Copy size={16} strokeWidth={1.75} aria-hidden />
                    Copy to every day
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {readOnly ? null : (
        <NetworkButton
          className="w-fit"
          onClick={() => void submit()}
          disabled={!dirty}
          loading={save.isPending}
          loadingLabel="Saving…"
        >
          Save opening hours
        </NetworkButton>
      )}
      {guard}
    </div>
  );
}
