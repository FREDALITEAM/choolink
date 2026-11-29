"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { RadioCardGroup } from "@/components/ui/RadioCardGroup";
import { Skeleton } from "@/components/ui/Skeleton";
import { api } from "@/lib/api/client";
import type { AdminVendorListItem, PromotionDto } from "@/lib/api/types/admin";
import type { CardDto } from "@/lib/api/types/marketplace";
import { formatDateTime } from "@/lib/format/dates";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { cn } from "@/lib/utils";
import { useAdminGet, useAdminWrite } from "../data";
import { ActionDialog, AdminPage, FormProblem } from "../ui";

type Kind = PromotionDto["kind"];
type Target = { id: string; name: string; detail: string };
type Draft = {
  kind: Kind;
  target: Target | null;
  label: PromotionDto["label"];
  startsAt: string;
  endsAt: string;
  sortOrder: string;
  isActive: boolean;
};

/** "2026-11-22T08:00" for a datetime-local input, in Ghana time (UTC). */
const toLocal = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");
const fromLocal = (value: string) => (value ? new Date(`${value}:00Z`).toISOString() : null);

function phase(
  p: PromotionDto,
  now: number | null,
): { text: string; tone: "success" | "info" | "neutral" } {
  if (p.live) return { text: "Live", tone: "success" };
  if (!p.isActive) return { text: "Off", tone: "neutral" };
  if (now !== null && new Date(p.startsAt).getTime() > now)
    return { text: "Scheduled", tone: "info" };
  return { text: "Ended", tone: "neutral" };
}

function TargetPicker({
  kind,
  value,
  onChange,
}: {
  kind: Kind;
  value: Target | null;
  onChange: (t: Target | null) => void;
}) {
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim(), 350);
  const results = useQuery({
    queryKey: ["admin", "promotion-picker", kind, q],
    enabled: q.length >= 2,
    queryFn: async ({ signal }): Promise<Target[]> => {
      if (kind === "FEATURED_MEAL") {
        const meals = (
          await api.get<CardDto[]>("marketplace/meals", { query: { q, limit: 10 }, signal })
        ).data;
        return meals.map((m) => ({ id: m.id, name: m.name, detail: m.vendor.name }));
      }
      const vendors = (
        await api.get<AdminVendorListItem[]>("admin/vendors", {
          query: { search: q, status: "VERIFIED", limit: 10 },
          signal,
        })
      ).data;
      return vendors.map((v) => ({ id: v.id, name: v.name, detail: `${v.area}, ${v.town}` }));
    },
  });

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-navy bg-navy-50 p-3">
        <span className="flex flex-col">
          <span className="font-semibold text-navy">{value.name}</span>
          <span className="text-[13px] text-ink-muted">{value.detail}</span>
        </span>
        <Button size="sm" variant="outline" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <FormField
        label={kind === "FEATURED_MEAL" ? "Find a meal" : "Find a verified vendor"}
        required
      >
        {(c) => (
          <Input
            {...c}
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type at least 2 letters"
          />
        )}
      </FormField>
      {results.isFetching ? <Skeleton className="h-12 rounded-lg" /> : null}
      {results.data ? (
        results.data.length === 0 ? (
          <p className="text-[13px] text-ink-muted">Nothing found.</p>
        ) : (
          <ul className="flex max-h-60 flex-col overflow-y-auto rounded-xl border border-line">
            {results.data.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onChange(t)}
                  className="flex w-full flex-col px-3 py-2 text-left hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none focus-visible:ring-inset"
                >
                  <span className="font-semibold text-navy">{t.name}</span>
                  <span className="text-[13px] text-ink-muted">{t.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}

export function PromotionsView() {
  const query = useAdminGet<PromotionDto[]>("admin/promotions");
  const write = useAdminWrite();
  const now = useNowMinute();
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const [deleting, setDeleting] = useState<PromotionDto | null>(null);

  function open(p: PromotionDto | null) {
    setEditing({
      id: p?.id ?? null,
      draft: {
        kind: p?.kind ?? "FEATURED_MEAL",
        target: p
          ? p.kind === "FEATURED_MEAL"
            ? { id: p.mealId ?? "", name: p.mealName ?? "Meal", detail: p.vendorName ?? "" }
            : { id: p.vendorId ?? "", name: p.vendorName ?? "Vendor", detail: "" }
          : null,
        label: p?.label ?? "PICKED_BY_CHOOLINK",
        startsAt: toLocal(p?.startsAt ?? null),
        endsAt: toLocal(p?.endsAt ?? null),
        sortOrder: String(p?.sortOrder ?? 0),
        isActive: p?.isActive ?? true,
      },
    });
  }
  const draft = editing?.draft;
  const setDraft = (change: Partial<Draft>) =>
    editing && setEditing({ ...editing, draft: { ...editing.draft, ...change } });

  return (
    <AdminPage
      title="Promotions"
      description="Featured meals and vendors on Home. Times are Ghana time."
      actions={<Button onClick={() => open(null)}>Add promotion</Button>}
    >
      {query.isPending ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : query.data.length === 0 ? (
        <EmptyState title="No promotions" description="Feature a meal or vendor on Home." />
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-white">
          {query.data.map((p) => {
            const state = phase(p, now);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold text-navy">
                    {p.kind === "FEATURED_MEAL" ? p.mealName : p.vendorName}
                    <span className="font-normal text-ink-muted">
                      {" "}
                      · {p.kind === "FEATURED_MEAL" ? `meal from ${p.vendorName}` : "vendor"}
                    </span>
                  </span>
                  <span className="text-[13px] text-ink-muted">
                    {p.label === "SPONSORED" ? "Sponsored" : "Picked by ChooLink"} · from{" "}
                    {formatDateTime(p.startsAt)}
                    {p.endsAt ? ` to ${formatDateTime(p.endsAt)}` : ", no end"} · order{" "}
                    {p.sortOrder}
                  </span>
                </span>
                <Badge tone={state.tone}>{state.text}</Badge>
                <Button size="sm" variant="outline" onClick={() => open(p)}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleting(p)}>
                  Delete
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <ActionDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing?.id ? "Edit promotion" : "Add a promotion"}
        confirmLabel="Save promotion"
        onConfirm={async () => {
          if (!draft) return;
          if (!draft.target)
            throw new FormProblem(
              draft.kind === "FEATURED_MEAL" ? "Choose a meal." : "Choose a vendor.",
            );
          const startsAt = fromLocal(draft.startsAt);
          const endsAt = fromLocal(draft.endsAt);
          if (startsAt && endsAt && endsAt <= startsAt)
            throw new FormProblem("The end must be after the start.");
          const body = {
            kind: draft.kind,
            ...(draft.kind === "FEATURED_MEAL"
              ? { mealId: draft.target.id }
              : { vendorId: draft.target.id }),
            label: draft.label,
            startsAt,
            endsAt,
            sortOrder: Number(draft.sortOrder || 0),
            isActive: draft.isActive,
          };
          return editing?.id
            ? write.mutateAsync({
                method: "put",
                path: `admin/promotions/${editing.id}`,
                body,
                fallback: "Promotion saved.",
              })
            : write.mutateAsync({
                method: "post",
                path: "admin/promotions",
                body,
                fallback: "Promotion added.",
              });
        }}
      >
        {draft ? (
          <div className="flex flex-col gap-4">
            <RadioCardGroup
              label="What to feature"
              columns={2}
              value={draft.kind}
              onValueChange={(kind) => setDraft({ kind: kind as Kind, target: null })}
              options={[
                { value: "FEATURED_MEAL", label: "A meal" },
                { value: "FEATURED_VENDOR", label: "A vendor" },
              ]}
            />
            <TargetPicker
              kind={draft.kind}
              value={draft.target}
              onChange={(target) => setDraft({ target })}
            />
            <RadioCardGroup
              label="Label shown to customers"
              columns={2}
              value={draft.label}
              onValueChange={(label) => setDraft({ label: label as Draft["label"] })}
              options={[
                { value: "PICKED_BY_CHOOLINK", label: "Picked by ChooLink" },
                {
                  value: "SPONSORED",
                  label: "Sponsored",
                  description: "Use when the vendor paid for it",
                },
              ]}
            />
            <div className={cn("grid gap-3 sm:grid-cols-2")}>
              <FormField label="Starts" hint="(empty = now)">
                {(c) => (
                  <Input
                    {...c}
                    type="datetime-local"
                    value={draft.startsAt}
                    onChange={(e) => setDraft({ startsAt: e.target.value })}
                  />
                )}
              </FormField>
              <FormField label="Ends" hint="(optional)">
                {(c) => (
                  <Input
                    {...c}
                    type="datetime-local"
                    value={draft.endsAt}
                    onChange={(e) => setDraft({ endsAt: e.target.value })}
                  />
                )}
              </FormField>
            </div>
            <FormField label="Order">
              {(c) => (
                <Input
                  {...c}
                  inputMode="numeric"
                  className="max-w-32"
                  value={draft.sortOrder}
                  onChange={(e) => setDraft({ sortOrder: e.target.value.replace(/\D/g, "") })}
                />
              )}
            </FormField>
            <Checkbox
              checked={draft.isActive}
              onCheckedChange={(isActive) => setDraft({ isActive })}
            >
              Active
            </Checkbox>
          </div>
        ) : null}
      </ActionDialog>
      <ActionDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this promotion?"
        description="It disappears from Home at once. To pause it instead, edit it and untick Active."
        confirmLabel="Delete"
        destructive
        onConfirm={() =>
          write.mutateAsync({ method: "delete", path: `admin/promotions/${deleting?.id}` })
        }
      />
    </AdminPage>
  );
}
