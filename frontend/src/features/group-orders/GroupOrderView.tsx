"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Bike, Clock3, MessageCircle, Plus, Sparkles, Store, Trash2, UsersRound } from "lucide-react";
import { ShareLinkCard } from "@/components/shared/ShareLinkCard";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { useAddresses } from "@/features/account/hooks";
import { useMe } from "@/features/auth/hooks";
import { usePlaceGroupOrder } from "@/features/group-orders/place";
import { errorMessage } from "@/lib/api/errors";
import type { GroupOrderCartItem, GroupOrderItemDto } from "@/lib/api/types/group-order";
import type { MealDto } from "@/lib/api/types/marketplace";
import { useSetting } from "@/lib/config/ConfigProvider";
import { formatDateTime } from "@/lib/format/dates";
import { formatGhs } from "@/lib/format/money";
import { useGroupOrder, useGroupOrderAction, useGroupOrderMenu, useRemoveGroupMember, useSaveGroupItems } from "./hooks";
import { GroupPaymentState } from "./GroupPaymentState";

type ExtraChoice = { extraId: string; optionId?: string; quantity: number };
type DraftLine = {
  key: string;
  mealId: string;
  quantity: number;
  extras: ExtraChoice[];
  unresolved: string[];
  mealName: string;
};

function draftFromItems(items: GroupOrderItemDto[], meals: MealDto[]): DraftLine[] {
  return items.map((item) => {
    const meal = meals.find((candidate) => candidate.id === item.mealId);
    const extras: ExtraChoice[] = [];
    const unresolved: string[] = [];
    for (const chosen of item.extras) {
      const extra = meal?.extras.find((candidate) =>
        candidate.name === chosen.name || candidate.name === chosen.displayName,
      );
      if (!extra) {
        unresolved.push(chosen.displayName);
        continue;
      }
      const option = chosen.optionLabel
        ? extra.options.find((candidate) => candidate.label === chosen.optionLabel)
        : undefined;
      if (extra.hasPriceOptions && !option) {
        unresolved.push(chosen.displayName);
        continue;
      }
      extras.push({ extraId: extra.id, ...(option ? { optionId: option.id } : {}), quantity: chosen.quantity });
    }
    return {
      key: item.id,
      mealId: item.mealId ?? "",
      quantity: item.quantity,
      extras,
      unresolved: [...unresolved, ...(!meal || item.unavailable ? [item.mealName] : [])],
      mealName: item.mealName,
    };
  });
}

function ExtrasEditor({
  meal,
  selected,
  onChange,
}: {
  meal: MealDto;
  selected: ExtraChoice[];
  onChange: (extras: ExtraChoice[]) => void;
}) {
  const extras = meal.extras;
  if (!extras.length) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <p className="text-[13px] font-semibold text-ink">Add-ons</p>
      {extras.map((extra) => {
        const choice = selected.find((item) => item.extraId === extra.id);
        return (
          <div key={extra.id} className="flex flex-col gap-2 rounded-lg bg-navy-50/60 p-3 sm:flex-row sm:items-center">
            <label className="flex min-w-0 flex-1 items-center gap-2 text-[14px] text-ink">
              <input
                type="checkbox"
                checked={Boolean(choice)}
                disabled={!extra.isAvailable && !choice}
                onChange={(event) => {
                  if (event.target.checked) {
                    onChange([...selected, { extraId: extra.id, quantity: 1 }]);
                  } else {
                    onChange(selected.filter((item) => item.extraId !== extra.id));
                  }
                }}
                className="size-4 accent-navy"
              />
              <span>{extra.name}</span>
              <span className="text-ink-muted">· GH₵ {extra.priceGhs}</span>
              {!extra.isAvailable ? <span className="text-danger">Unavailable</span> : null}
            </label>
            {choice ? (
              <div className="flex flex-wrap gap-2">
                {extra.hasPriceOptions ? (
                  <select
                    aria-label={`${extra.name} option`}
                    value={choice.optionId ?? ""}
                    onChange={(event) =>
                      onChange(selected.map((item) => {
                        if (item.extraId !== extra.id) return item;
                        if (!event.target.value) {
                          const updated = { ...item };
                          delete updated.optionId;
                          return updated;
                        }
                        return { ...item, optionId: event.target.value };
                      }))
                    }
                    className="h-10 rounded-lg border border-line bg-white px-2 text-[14px]"
                  >
                    <option value="">Choose an option</option>
                    {extra.options.filter((option) => option.isAvailable).map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label} · GH₵ {option.priceGhs}
                      </option>
                    ))}
                  </select>
                ) : null}
                <Input
                  type="number"
                  aria-label={`${extra.name} quantity`}
                  min={1}
                  max={extra.maxQuantity}
                  value={choice.quantity}
                  onChange={(event) =>
                    onChange(selected.map((item) =>
                      item.extraId === extra.id
                        ? { ...item, quantity: Math.max(1, Math.min(extra.maxQuantity, Number(event.target.value))) }
                        : item,
                    ))
                  }
                  className="w-20"
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function MealsEditor({
  id,
  items,
  isOpen,
  slug,
}: {
  id: string;
  items: GroupOrderItemDto[];
  isOpen: boolean;
  slug: string;
}) {
  const menuQuery = useGroupOrderMenu(slug, isOpen);
  const save = useSaveGroupItems(id);
  const maxQty = Number(useSetting("group_orders.max_qty_per_person", 99));
  const [draftOverride, setDraftOverride] = useState<DraftLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const meals = useMemo(
    () => menuQuery.data?.menu.flatMap((section) => section.meals) ?? [],
    [menuQuery.data],
  );

  const draft = draftOverride ?? (menuQuery.data ? draftFromItems(items, meals) : []);

  function updateLine(key: string, change: Partial<DraftLine>) {
    setDraftOverride((current) =>
      (current ?? draftFromItems(items, meals)).map((line) =>
        line.key === key ? { ...line, ...change } : line,
      ),
    );
  }

  function addLine() {
    const meal = meals.find((candidate) => candidate.isAvailable && !candidate.soldOutBySystem);
    if (!meal) return;
    setDraftOverride((current) => [
      ...(current ?? draftFromItems(items, meals)),
      { key: crypto.randomUUID(), mealId: meal.id, quantity: 1, extras: [], unresolved: [], mealName: meal.name },
    ]);
  }

  async function saveItems() {
    setError(null);
    if (draft.length > 10) {
      setError("At most 10 meal lines are allowed in a group order.");
      return;
    }
    if (draft.reduce((total, line) => total + line.quantity, 0) > maxQty) {
      setError(`At most ${maxQty} plates can be added per person.`);
      return;
    }
    if (draft.some((line) => line.extras.some((choice) => {
      const extra = meals.find((meal) => meal.id === line.mealId)?.extras.find((item) => item.id === choice.extraId);
      return Boolean(extra?.hasPriceOptions && !choice.optionId);
    }))) {
      setError("Choose an option for each add-on before saving.");
      return;
    }
    try {
      const next: GroupOrderCartItem[] = draft.map((line) => ({
        mealId: line.mealId,
        quantity: line.quantity,
        extras: line.extras,
      }));
      await save.mutateAsync(next);
      setDraftOverride(null);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  if (menuQuery.isPending) return <Skeleton className="h-40 rounded-xl" />;
  if (menuQuery.isError) {
    return <ErrorState error={menuQuery.error} onRetry={() => void menuQuery.refetch()} />;
  }

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-bold text-navy">Your meals</h2>
          <p className="mt-1 text-[13px] leading-5 text-ink-muted">
            Choose what you want from {menuQuery.data?.vendor.name}. Up to 10 meal lines and {maxQty} plates per person.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={addLine} disabled={!meals.some((meal) => meal.isAvailable) || draft.length >= 10}>
          <Plus size={16} aria-hidden /> Add meal
        </Button>
      </div>
      {error ? <FormAlert>{error}</FormAlert> : null}
      {draft.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-4 text-[14px] text-ink-muted">
          You haven&apos;t added any meals yet.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {draft.map((line) => {
            const meal = meals.find((candidate) => candidate.id === line.mealId);
            return (
              <div key={line.key} className="flex flex-col gap-3 rounded-xl border border-line p-3 sm:p-4">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <label className="mb-1 block text-[13px] font-semibold text-ink">Meal</label>
                    <select
                      value={line.mealId}
                      onChange={(event) => updateLine(line.key, { mealId: event.target.value, extras: [], unresolved: [] })}
                      className="h-11 w-full rounded-lg border border-line bg-white px-3 text-[14px] focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                    >
                      {!meal ? <option value={line.mealId}>{line.mealName} · no longer available</option> : null}
                      {meal ? <option value={meal.id}>{meal.name} · GH₵ {meal.priceGhs}</option> : null}
                      {meals.filter((candidate) => candidate.isAvailable && !candidate.soldOutBySystem).map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.name} · GH₵ {candidate.priceGhs}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove meal"
                    onClick={() => {
                      setDraftOverride((current) =>
                        (current ?? draftFromItems(items, meals)).filter((entry) => entry.key !== line.key),
                      );
                    }}
                    className="mt-6 grid size-10 shrink-0 place-items-center rounded-lg text-danger hover:bg-danger-50 focus-visible:ring-2 focus-visible:ring-gold"
                  >
                    <Trash2 size={18} aria-hidden />
                  </button>
                </div>
                <FormField label="Quantity">
                  {(control) => (
                    <Input
                      {...control}
                      type="number"
                      min={1}
                      max={maxQty}
                      value={line.quantity}
                      onChange={(event) => updateLine(line.key, { quantity: Math.max(1, Number(event.target.value)) })}
                    />
                  )}
                </FormField>
                {meal ? (
                  <ExtrasEditor
                    meal={meal}
                    selected={line.extras}
                    onChange={(extras) => updateLine(line.key, { extras })}
                  />
                ) : (
                  <p className="rounded-lg bg-warning-50 p-3 text-[13px] text-ink">
                    This meal is no longer available. Remove it or choose another meal to continue.
                  </p>
                )}
                {line.unresolved.length ? (
                  <p className="flex items-start gap-2 rounded-lg bg-warning-50 p-3 text-[13px] leading-5 text-ink">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden />
                    Could not match: {line.unresolved.join(", ")}. Choose the meal again or remove this line before saving.
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      <Button onClick={() => void saveItems()} disabled={!draftOverride || save.isPending || draft.some((line) => !line.mealId || line.unresolved.length > 0)}>
        {save.isPending ? "Saving…" : "Save my meals"}
      </Button>
    </Card>
  );
}

function PlaceGroupOrder({ id, group }: { id: string; group: NonNullable<ReturnType<typeof useGroupOrder>["data"]> }) {
  const router = useRouter();
  const me = useMe();
  const addresses = useAddresses(group.fulfilment === "DELIVERY");
  const place = usePlaceGroupOrder(id);
  const [paymentMode, setPaymentMode] = useState<"SELF" | "PAY_FOR_ME">("SELF");
  const [addressId, setAddressId] = useState("");
  const [town, setTown] = useState("");
  const [area, setArea] = useState("");
  const [landmark, setLandmark] = useState("");
  const [directions, setDirections] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [payForMeName, setPayForMeName] = useState("");
  const [payForMeMessage, setPayForMeMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const address = addresses.data?.find((item) => item.id === addressId);
  const recipientPhone = phone.trim() || address?.recipientPhone || me.data?.phone || "";

  async function submit() {
    setError(null);
    try {
      const result = await place.mutateAsync({
        paymentMode,
        recipientName: [me.data?.firstName, me.data?.lastName].filter(Boolean).join(" ") || null,
        ...(group.fulfilment === "DELIVERY"
          ? {
              ...(address ? { addressId: address.id } : {}),
              delivery: address
                ? null
                : { town: town.trim() || null, area: area.trim(), landmark: landmark.trim() || null, directions: directions.trim() || undefined },
              recipientPhone: recipientPhone || null,
            }
          : {}),
        note: note.trim() || null,
        ...(paymentMode === "PAY_FOR_ME"
          ? { payForMe: { displayName: payForMeName.trim() || null, message: payForMeMessage.trim() || null } }
          : {}),
      });
      if (result.payment?.authorizationUrl) {
        window.location.assign(result.payment.authorizationUrl);
      } else {
        router.push(`/orders/${result.order.id}`);
      }
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  return (
    <Card className="flex flex-col gap-4 border-gold/40 bg-gradient-to-br from-white to-gold-50/50 p-4 sm:p-5">
      <div>
        <h2 className="text-[18px] font-bold text-navy">Place one order</h2>
        <p className="mt-1 text-[13px] leading-5 text-ink-muted">
          You place and pay for the combined order. Each person&apos;s amount is an estimate to help you coordinate; ChooLink does not collect repayments from members.
        </p>
      </div>
      {error ? <FormAlert>{error}</FormAlert> : null}
      <div className="flex flex-col gap-2">
        <p className="text-[14px] font-semibold text-ink">How will the order be paid?</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["SELF", "PAY_FOR_ME"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={paymentMode === mode}
              onClick={() => setPaymentMode(mode)}
              className={`rounded-lg border p-3 text-left text-[14px] font-semibold ${paymentMode === mode ? "border-navy bg-navy-50 text-navy" : "border-line bg-white text-ink"}`}
            >
              {mode === "SELF" ? "I’ll pay now" : "Create a Pay for Me link"}
            </button>
          ))}
        </div>
      </div>
      {paymentMode === "PAY_FOR_ME" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Name shown with the link">
            {(control) => <Input {...control} value={payForMeName} onChange={(event) => setPayForMeName(event.target.value)} maxLength={60} />}
          </FormField>
          <FormField label="Message">
            {(control) => <Input {...control} value={payForMeMessage} onChange={(event) => setPayForMeMessage(event.target.value)} maxLength={160} />}
          </FormField>
        </div>
      ) : null}
      {group.fulfilment === "DELIVERY" ? (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-3 sm:p-4">
          {addresses.isError ? <FormAlert>{errorMessage(addresses.error)}</FormAlert> : null}
          {addresses.isPending ? <p className="text-[13px] text-ink-muted">Loading saved addresses…</p> : null}
          <FormField label="Saved delivery address">
            {(control) => (
              <select
                {...control}
                value={addressId}
                onChange={(event) => setAddressId(event.target.value)}
                className="h-11 w-full rounded-lg border border-line bg-white px-3 text-[14px]"
              >
                <option value="">Enter a new address</option>
                {(addresses.data ?? []).map((item) => (
                  <option key={item.id} value={item.id}>{item.label} · {item.area}</option>
                ))}
              </select>
            )}
          </FormField>
          {!address ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Town" required>
                {(control) => <Input {...control} value={town} onChange={(event) => setTown(event.target.value)} />}
              </FormField>
              <FormField label="Area" required>
                {(control) => <Input {...control} value={area} onChange={(event) => setArea(event.target.value)} />}
              </FormField>
              <FormField label="Landmark">
                {(control) => <Input {...control} value={landmark} onChange={(event) => setLandmark(event.target.value)} />}
              </FormField>
              <FormField label="Directions">
                {(control) => <Input {...control} value={directions} onChange={(event) => setDirections(event.target.value)} />}
              </FormField>
            </div>
          ) : null}
          <FormField label="Recipient phone" required>
            {(control) => <Input {...control} type="tel" value={phone || address?.recipientPhone || me.data?.phone || ""} onChange={(event) => setPhone(event.target.value)} />}
          </FormField>
        </div>
      ) : null}
      <FormField label="Note for the store">
        {(control) => <Textarea {...control} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3} />}
      </FormField>
      <Button onClick={() => void submit()} disabled={!group.canPlace || place.isPending || (group.fulfilment === "DELIVERY" && (!recipientPhone || (!address && (!town.trim() || !area.trim()))))}>
        {place.isPending ? "Placing order…" : "Place group order"}
      </Button>
    </Card>
  );
}

export function GroupOrderView({ id }: { id: string }) {
  const router = useRouter();
  const query = useGroupOrder(id);
  const remove = useRemoveGroupMember(id);
  const [actionError, setActionError] = useState<string | null>(null);
  const action = useGroupOrderAction(id, query.data?.isHost ? "cancel" : "leave");

  if (query.isPending) {
    return <div className="mx-auto flex w-full max-w-3xl flex-col gap-4"><Skeleton className="h-32 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>;
  }
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const group = query.data;
  if (!group) return null;

  async function performAction() {
    const message = group.isHost ? "Cancel this group order?" : "Leave this group order?";
    if (!window.confirm(message)) return;
    setActionError(null);
    try {
      await action.mutateAsync();
      if (!group.isHost) router.push("/groups");
    } catch (reason) {
      setActionError(errorMessage(reason));
    }
  }

  const displayStatus = group.status === "OPEN" && !group.open ? "EXPIRED" : group.status;
  const statusTone = displayStatus === "OPEN" ? "success" : displayStatus === "PLACED" ? "info" : "neutral";
  const statusLabel =
    displayStatus === "OPEN"
      ? "Collecting meals"
      : displayStatus === "PLACED"
        ? "Order placed"
        : displayStatus === "CANCELLED"
          ? "Cancelled"
          : "Closed";
  const ownItems = group.members.find((member) => member.isYou)?.items ?? [];

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-5 py-2 sm:gap-6 sm:py-4">
      <Link
        href="/groups"
        className="inline-flex w-fit items-center gap-2 rounded-lg py-1 text-[14px] font-semibold text-ink-muted transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
      >
        <ArrowLeft size={17} aria-hidden /> My groups
      </Link>

      <Card className="relative isolate overflow-hidden border-navy/10 p-0 shadow-raised">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-16 -z-10 size-72 rounded-full bg-gold/20 blur-3xl"
        />
        <div className="relative flex flex-col gap-5 bg-gradient-to-br from-navy via-navy-800 to-navy-950 px-5 py-6 text-white sm:flex-row sm:items-center sm:justify-between sm:px-7 sm:py-8">
          <div className="flex min-w-0 items-start gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/10 text-gold shadow-sm sm:size-16">
              <UsersRound size={28} strokeWidth={1.8} aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] text-gold-200 uppercase">
                <Sparkles size={13} aria-hidden /> Group order
              </p>
              <h1 className="mt-1 break-words text-[25px] leading-8 font-extrabold tracking-[-0.02em] sm:text-[30px] sm:leading-9">
                {group.title}
              </h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-white/80">
                <span className="font-semibold text-white">{group.vendor.name}</span>
                <span aria-hidden className="text-white/40">·</span>
                <span className="inline-flex items-center gap-1.5">
                  {group.fulfilment === "PICKUP" ? <Store size={15} aria-hidden /> : <Bike size={15} aria-hidden />}
                  {group.fulfilment === "PICKUP" ? "Pickup" : "Delivery"}
                  {group.fulfilment === "DELIVERY" && group.deliveryZone ? ` · ${group.deliveryZone.name}` : ""}
                </span>
              </p>
            </div>
          </div>
          <Badge tone={statusTone} className="self-start border border-white/15 bg-white/10 text-white sm:self-center">
            {statusLabel}
          </Badge>
        </div>
        <div className="grid gap-3 bg-white p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:px-6 sm:py-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-xl bg-navy-50 text-navy">
                <UsersRound size={17} aria-hidden />
              </span>
              <span>
                <span className="block text-[11px] font-semibold text-ink-muted">People</span>
                <span className="block text-[14px] font-bold text-navy">{group.members.length}</span>
              </span>
            </div>
            <span className="hidden h-8 w-px bg-line sm:block" aria-hidden />
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold-100 text-navy">
                <Clock3 size={17} aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-semibold text-ink-muted">
                  {group.open ? "Closes in" : group.placedAt ? "Placed" : "Closed"}
                </span>
                {group.open ? (
                  <CountdownPill
                    until={group.closesAt}
                    purpose="before this group closes"
                    onExpire={() => void query.refetch()}
                    className="mt-0.5"
                  />
                ) : (
                  <span className="block text-[13px] font-semibold text-navy">
                    {formatDateTime(group.placedAt ?? group.closesAt)}
                  </span>
                )}
              </span>
            </div>
          </div>
          {group.order ? (
            <Button variant="outline" className="w-full sm:w-auto" onClick={() => router.push(`/orders/${group.order!.id}`)}>
              View order details
            </Button>
          ) : null}
        </div>
      </Card>

      {group.status === "PLACED" && group.order ? (
        <GroupPaymentState
          awaitingPayment={
            group.order.status === "AWAITING_PAYMENT" &&
            group.order.paymentStatus === "UNPAID"
          }
          isHost={group.isHost}
          orderId={group.order.id}
          order={group.order}
        />
      ) : null}

      {group.share && group.open ? (
        <Card className="relative isolate overflow-hidden border-gold/30 bg-gradient-to-br from-white via-white to-gold-100/40 p-4 shadow-card sm:p-5">
          <div aria-hidden className="pointer-events-none absolute -top-12 -right-10 -z-10 size-36 rounded-full bg-gold/30 blur-3xl" />
          <div className="mb-4 flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold-100 text-navy">
              <UsersRound size={19} aria-hidden />
            </span>
            <div>
              <h2 className="text-[17px] leading-6 font-bold text-navy">Make it a group meal</h2>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-muted">
                Invite people to join and add the meals they want.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
            <div className="min-w-0 flex-1">
              <ShareLinkCard
                url={group.share.url}
                message={group.share.text}
                title="Invite link"
                className="border-navy/10 bg-white/90"
              />
            </div>
            <a
              href={group.share.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center gap-2 self-start rounded-lg bg-[#128C7E] px-5 py-3 text-[14px] font-bold text-white shadow-sm transition-colors hover:bg-[#0E756A] focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:outline-none sm:self-center"
            >
              <MessageCircle size={18} aria-hidden /> Share on WhatsApp
            </a>
          </div>
        </Card>
      ) : null}

      <Card className="flex flex-col gap-4 p-4 shadow-card sm:gap-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-navy-50 text-navy">
              <UsersRound size={20} aria-hidden />
            </span>
            <div>
              <h2 className="text-[18px] leading-6 font-bold text-navy">The group table</h2>
              <p className="text-[13px] leading-5 text-ink-muted">Everyone&apos;s picks, together in one place</p>
            </div>
          </div>
          <Badge tone="neutral">{group.members.length} {group.members.length === 1 ? "person" : "people"}</Badge>
        </div>
        <div className="flex flex-col gap-3.5">
          {[...group.members].sort((a, b) => Number(b.isYou) - Number(a.isYou)).map((member) => (
            <section
              key={member.userId}
              className={`overflow-hidden rounded-2xl border ${
                member.isYou ? "border-gold/40 bg-gradient-to-br from-gold-50/70 to-white" : "border-line bg-white"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`grid size-11 shrink-0 place-items-center rounded-full text-[14px] font-extrabold ${
                    member.isYou ? "bg-gold text-navy" : "bg-navy-100 text-navy"
                  }`}>
                    {member.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 text-[15px] font-bold text-navy">
                      <span className="truncate">{member.name}</span>
                      {member.isHost ? <span className="rounded-full bg-navy-100 px-2 py-0.5 text-[10px] font-bold tracking-wide text-navy uppercase">Host</span> : null}
                      {member.isYou ? <span className="rounded-full bg-gold-100 px-2 py-0.5 text-[10px] font-bold tracking-wide text-gold-700 uppercase">You</span> : null}
                    </p>
                    <p className="mt-0.5 text-[12px] text-ink-muted">
                      {member.items.length ? `${member.items.length} ${member.items.length === 1 ? "meal" : "meals"} selected` : "Still deciding what to have"}
                    </p>
                  </div>
                </div>
                {group.isHost && group.open && !member.isHost ? (
                  <Button variant="ghost" size="sm" className="text-danger hover:bg-danger-50 hover:text-danger" disabled={remove.isPending}
                    onClick={async () => {
                      if (!window.confirm(`Remove ${member.name} from this group?`)) return;
                      setActionError(null);
                      try {
                        await remove.mutateAsync(member.userId);
                      } catch (reason) {
                        setActionError(errorMessage(reason));
                      }
                    }}>
                    Remove
                  </Button>
                ) : null}
              </div>
              {member.items.length ? (
                <ul className="flex flex-col divide-y divide-line border-t border-line px-3.5 sm:px-4">
                  {member.items.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-3 py-3 text-[14px] first:pt-3 last:pb-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-navy-50 text-navy">
                          <span className="text-[11px] font-bold">{item.quantity}×</span>
                        </span>
                        <div className="min-w-0">
                        <p className={`font-semibold ${item.unavailable ? "text-danger line-through" : "text-ink"}`}>{item.mealName}</p>
                        {item.unitPriceGhs ? (
                          <p className="text-[12px] leading-5 text-ink-muted">
                            {formatGhs(item.unitPriceGhs)} each
                            {item.deal ? ` · Deal (regularly ${formatGhs(item.deal.regularUnitPriceGhs)})` : ""}
                          </p>
                        ) : null}
                        {item.extras.length ? <p className="text-[12px] leading-5 text-ink-muted">{item.extras.map((extra) => `${extra.quantity > 1 ? `${extra.quantity} × ` : ""}${extra.displayName}`).join(", ")}</p> : null}
                        {item.note ? <p className="text-[12px] leading-5 text-success-700">{item.note}</p> : null}
                        {item.unavailable ? <p className="text-[12px] font-semibold text-danger">No longer on the menu</p> : null}
                        </div>
                      </div>
                      <span className={`shrink-0 pt-1 font-bold tabular-nums ${item.unavailable ? "text-danger" : "text-navy"}`}>{item.lineTotalGhs ? formatGhs(item.lineTotalGhs) : "Unavailable"}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {!member.items.length ? (
                <div className="mx-3.5 mb-3.5 rounded-xl border border-dashed border-line bg-white/70 px-3 py-3 text-[13px] text-ink-muted sm:mx-4 sm:mb-4">
                  {member.isYou ? "Add a meal below when you’re ready." : "Their meal choices will appear here."}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line bg-white/70 px-3.5 py-3 sm:px-4">
                <span className="text-[12px] font-semibold text-ink-muted">
                  {member.isYou ? "Your share" : group.status === "PLACED" ? "Share guide" : "Estimated share"}
                  <span className="font-normal"> · food {formatGhs(member.itemsTotalGhs)}
                    {group.fulfilment === "DELIVERY" ? ` + delivery ${formatGhs(member.deliveryShareGhs)}` : ""}
                  </span>
                </span>
                <span className="text-[16px] font-extrabold tabular-nums text-navy">{formatGhs(member.totalGhs)}</span>
              </div>
            </section>
          ))}
        </div>
        <div className="rounded-2xl border border-navy/10 bg-navy-50/60 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-white text-navy shadow-sm">
              <Store size={16} aria-hidden />
            </span>
            <h3 className="text-[14px] font-bold text-navy">Order summary</h3>
          </div>
          <div className="flex flex-col gap-2 text-[14px]">
          <div className="flex justify-between gap-3"><span className="text-ink-muted">Food subtotal</span><span className="font-semibold tabular-nums text-ink">{formatGhs(group.totals.itemsSubtotalGhs)}</span></div>
          {group.fulfilment === "DELIVERY" ? <div className="flex justify-between gap-3"><span className="text-ink-muted">Delivery</span><span className="font-semibold tabular-nums text-ink">{formatGhs(group.totals.deliveryFeeGhs)}</span></div> : null}
          <div className="mt-1 flex justify-between gap-3 border-t border-navy/10 pt-3 text-[16px] font-extrabold text-navy"><span>{group.status === "PLACED" ? "Order total" : "Estimated total"}</span><span className="tabular-nums">{formatGhs(group.totals.totalGhs)}</span></div>
          {group.open && group.isHost && group.totals.serviceFeeGhs ? (
            <>
              <div className="flex justify-between gap-3 text-ink-muted"><span>Service fee</span><span className="tabular-nums">{formatGhs(group.totals.serviceFeeGhs)}</span></div>
              {group.totals.payableTotalGhs ? <div className="flex justify-between gap-3 font-bold text-navy"><span>Payable total</span><span className="tabular-nums">{formatGhs(group.totals.payableTotalGhs)}</span></div> : null}
            </>
          ) : null}
          </div>
        </div>
        <p className="text-[12px] leading-5 text-ink-muted">
          Shares are a guide to each person&apos;s portion. The host pays the full order; ChooLink does not manage member repayments.
        </p>
      </Card>

      {group.open ? (
        <MealsEditor id={id} items={ownItems} isOpen={group.open} slug={group.vendor.slug} />
      ) : null}

      {group.open && group.isHost ? (
        <Card className="flex flex-col gap-4 p-4 sm:p-5">
          <div>
            <h2 className="text-[18px] font-bold text-navy">Ready to place?</h2>
            <p className="mt-1 text-[13px] leading-5 text-ink-muted">The order can be placed when all meals are available and the store can accept it.</p>
          </div>
          {group.placeBlockers.length ? (
            <ul className="flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning-50 p-3 text-[14px] text-ink">
              {group.placeBlockers.map((blocker) => <li key={blocker} className="flex gap-2"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden />{blocker}</li>)}
            </ul>
          ) : null}
          <PlaceGroupOrder id={id} group={group} />
        </Card>
      ) : null}

      {actionError ? <FormAlert>{actionError}</FormAlert> : null}
      {group.open ? (
        <Button variant="outline" className="w-full" onClick={() => void performAction()} disabled={action.isPending}>
          {action.isPending ? "Please wait…" : group.isHost ? "Cancel group order" : "Leave group"}
        </Button>
      ) : null}
      {group.status === "CANCELLED" ? (
        <EmptyState title="This group was cancelled" description="The group is closed and can no longer be changed." />
      ) : null}
      {group.status === "EXPIRED" || (group.status === "OPEN" && !group.open) ? (
        <EmptyState title="This group order has closed" description="The time to add meals ran out before the host placed an order." />
      ) : null}
    </main>
  );
}
