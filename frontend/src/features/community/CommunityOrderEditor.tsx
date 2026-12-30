"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/FormAlert";
import { Price } from "@/components/shared/Price";
import { DealPrice } from "@/components/shared/DealPrice";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { MealDetailDto, StorefrontDto } from "@/lib/api/types/marketplace";
import type { OrderDto, QuoteDto } from "@/lib/api/types/order";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { toast } from "@/lib/toast";
import { formatGhs } from "@/lib/format/money";
import { useSetting } from "@/lib/config/ConfigProvider";
import { communityKeys } from "./hooks";

type Props = {
  order: OrderDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemovePost: () => void;
};

type EditLine = {
  key: string;
  mealId: string;
  quantity: number;
  extras: { extraId: string; optionId: string; quantity: number }[];
};

function isEditable(order: OrderDto) {
  return (
    order.paymentStatus === "UNPAID" &&
    order.status === "AWAITING_PAYMENT" &&
    ((order.paymentMode === "COMMUNITY" && order.community?.status === "OPEN") ||
      (order.paymentMode === "PAY_FOR_ME" && order.payForMe?.status === "OPEN"))
  );
}

export function CommunityOrderEditor({ order, open, onOpenChange, onRemovePost }: Props) {
  const queryClient = useQueryClient();
  const dealsEnabled = useSetting("deals.enabled", false);
  const [lines, setLines] = useState<EditLine[]>(() =>
    order.items.map((item, index) => ({
      key: `${item.mealId}-${index}`,
      mealId: item.mealId,
      quantity: item.quantity,
      extras: item.extras.map(({ extraId, optionId, quantity }) => ({
        extraId,
        optionId,
        quantity,
      })),
    })),
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const firstMealId = order.items[0]?.mealId;
  const mealDetail = useQuery({
    queryKey: ["community-order-edit-meal", firstMealId],
    enabled: open && Boolean(firstMealId),
    retry: false,
    queryFn: async ({ signal }) =>
      (await api.get<MealDetailDto>(`marketplace/meals/${firstMealId}`, { signal })).data,
  });
  const vendorSlug = mealDetail.data?.vendor.slug;
  const storefront = useQuery({
    queryKey: ["community-order-edit-menu", vendorSlug],
    enabled: open && Boolean(vendorSlug),
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }) =>
      (await api.get<StorefrontDto>(`marketplace/vendors/${vendorSlug}`, { signal })).data,
  });

  const mealsById = useMemo(() => {
    const orderMealIds = new Set(order.items.map((item) => item.mealId));
    const menuMeals = storefront.data?.menu.flatMap((category) => category.meals) ?? [];
    return new Map(
      menuMeals.filter((meal) => orderMealIds.has(meal.id)).map((meal) => [meal.id, meal]),
    );
  }, [order.items, storefront.data]);

  const matchingZones = (storefront.data?.deliveryZones ?? []).filter(
    (zone) => zone.name === order.delivery?.zone,
  );
  const deliveryZoneId =
    order.fulfilment === "DELIVERY" && matchingZones.length === 1 ? matchingZones[0].id : null;

  const body = useMemo(
    () => ({
      items: lines.map((line) => ({
        mealId: line.mealId,
        quantity: line.quantity,
        extras: [
          ...line.extras
            .filter((extra) => extra.quantity > 0)
            .reduce((entries, extra) => {
              const key = `${extra.extraId}:${extra.optionId}`;
              const existing = entries.get(key);
              entries.set(key, {
                extraId: extra.extraId,
                optionId: extra.optionId,
                quantity: (existing?.quantity ?? 0) + extra.quantity,
              });
              return entries;
            }, new Map<string, { extraId: string; optionId: string; quantity: number }>())
            .values(),
        ],
      })),
      fulfilment: order.fulfilment,
      deliveryZoneId: order.fulfilment === "DELIVERY" ? deliveryZoneId : null,
    }),
    [deliveryZoneId, lines, order.fulfilment],
  );
  const bodyKey = JSON.stringify(body);
  const debouncedKey = useDebouncedValue(bodyKey, 350);
  const quoteBody = JSON.parse(debouncedKey) as typeof body;
  const needsZone = order.fulfilment === "DELIVERY" && !deliveryZoneId;
  const quote = useQuery({
    queryKey: ["community-order-edit-quote", order.id, quoteBody],
    enabled: open && lines.length > 0 && !needsZone,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) =>
      (await api.post<QuoteDto>("orders/quote", { body: quoteBody, signal })).data,
  });

  function updateLine(key: string, update: (line: EditLine) => EditLine) {
    setLines((current) => current.map((line) => (line.key === key ? update(line) : line)));
  }

  async function save() {
    if (saving || lines.length === 0 || !quote.data?.canOrder || quote.isFetching || needsZone)
      return;
    setSaveError(null);
    setSaving(true);
    try {
      const { data } = await api.patch<OrderDto>(`orders/${order.id}/items`, {
        body: { items: body.items },
      });
      queryClient.setQueryData(["orders", "detail", order.id], data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["orders"] }),
        queryClient.invalidateQueries({ queryKey: communityKeys.feed() }),
        order.community
          ? queryClient.invalidateQueries({ queryKey: communityKeys.detail(order.community.id) })
          : Promise.resolve(),
      ]);
      toast.success(
        order.paymentMode === "COMMUNITY"
          ? "Your community request was updated."
          : "Your order was updated.",
      );
      onOpenChange(false);
    } catch (failure) {
      if (failure instanceof ApiError && failure.key === "stock_changed") {
        await quote.refetch();
        setSaveError(failure.message);
      } else if (failure instanceof ApiError && failure.status >= 500) {
        setSaveError("We couldn't save your changes right now. Please try again.");
      } else {
        setSaveError(errorMessage(failure));
      }
    } finally {
      setSaving(false);
    }
  }

  if (!isEditable(order)) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={order.paymentMode === "COMMUNITY" ? "Edit request" : "Edit meal"}
      description="Update meal quantities and extras."
      className="max-h-[calc(100dvh-1rem)] max-w-2xl !gap-0 !overflow-hidden !p-0 sm:max-h-[calc(100dvh-2rem)] [&>div:first-child]:shrink-0 [&>div:first-child]:border-b [&>div:first-child]:border-line [&>div:first-child]:p-4 sm:[&>div:first-child]:p-5 [&>div:last-child]:shrink-0 [&>div:last-child]:border-t [&>div:last-child]:border-line [&>div:last-child]:bg-surface [&>div:last-child]:p-4 sm:[&>div:last-child]:px-5"
      footer={
        <>
          <Button
            variant="outline"
            fullWidth
            className="sm:w-auto"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            fullWidth
            className="sm:w-auto"
            loading={saving}
            loadingLabel="Saving changes…"
            disabled={
              saving ||
              quote.isFetching ||
              lines.length === 0 ||
              needsZone ||
              !quote.data?.canOrder ||
              quote.data?.problems.length !== 0 ||
              debouncedKey !== bodyKey
            }
            onClick={() => void save()}
          >
            Save changes
          </Button>
        </>
      }
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
        {!mealDetail.isPending && mealDetail.isError ? (
          <FormAlert>{errorMessage(mealDetail.error)}</FormAlert>
        ) : null}
        {storefront.isPending && vendorSlug ? (
          <p role="status" className="text-sm text-ink-muted">
            Loading meal options…
          </p>
        ) : null}
        {storefront.isError ? <FormAlert>{errorMessage(storefront.error)}</FormAlert> : null}
        {needsZone ? (
          <FormAlert>
            We can&apos;t safely identify the delivery zone for this request, so it can&apos;t be
            edited online. Please contact support for help.
          </FormAlert>
        ) : null}

        <div className="flex flex-col gap-4">
          {lines.map((line, index) => {
            const meal = mealsById.get(line.mealId);
            const quoteLine = quote.data?.lines[index];
            const mealName =
              meal?.name ??
              order.items.find((item) => item.mealId === line.mealId)?.mealName ??
              "Meal";
            const stockProblems =
              quote.data?.problems.filter(
                (problem) =>
                  problem.code === "INSUFFICIENT_STOCK" && problem.mealId === line.mealId,
              ) ?? [];
            return (
              <section
                key={line.key}
                aria-label={mealName}
                className="overflow-hidden rounded-2xl border border-navy-100 bg-surface shadow-sm"
              >
                <div className="bg-navy-50/70 p-3 sm:p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[11px] leading-4 font-bold tracking-[0.12em] text-ink-muted uppercase">
                        Meal
                      </span>
                      <h3 className="mt-0.5 text-[16px] leading-5 font-bold text-navy">
                        {mealName}
                      </h3>
                      {stockProblems.map((problem, problemIndex) => (
                        <p
                          key={`${problem.code}-${problemIndex}`}
                          role="alert"
                          className="mt-1 text-[13px] leading-[18px] font-semibold text-danger"
                        >
                          {problem.message}
                        </p>
                      ))}
                      {meal ? (
                        <div className="mt-1">
                          <DealPrice
                            priceGhs={quoteLine?.unitPriceGhs ?? meal.priceGhs}
                            regularPriceGhs={meal.regularPriceGhs}
                            deal={quoteLine ? quoteLine.deal : meal.deal}
                            size="inline"
                          />
                        </div>
                      ) : null}
                      {dealsEnabled && quoteLine?.dealNote ? (
                        <p className="mt-1 rounded-md bg-warning-50 px-2 py-1 text-[12px] leading-4 font-medium text-warning">
                          {quoteLine.dealNote}
                        </p>
                      ) : null}
                    </div>
                    <div
                      className="flex h-10 shrink-0 items-center rounded-xl border border-line bg-surface p-0.5"
                      aria-label={`Quantity of ${mealName}`}
                    >
                      <Button
                        size="sm"
                        variant="ghost"
                        className="size-9 px-0"
                        aria-label={`Remove one ${mealName}`}
                        disabled={line.quantity <= 1}
                        onClick={() =>
                          updateLine(line.key, (current) => ({
                            ...current,
                            quantity: Math.max(1, current.quantity - 1),
                          }))
                        }
                      >
                        <Minus size={16} aria-hidden />
                      </Button>
                      <span className="min-w-8 text-center text-sm font-bold text-navy tabular-nums">
                        {line.quantity}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="size-9 px-0"
                        aria-label={`Add one ${mealName}`}
                        onClick={() =>
                          updateLine(line.key, (current) => ({
                            ...current,
                            quantity: current.quantity + 1,
                          }))
                        }
                      >
                        <Plus size={16} aria-hidden />
                      </Button>
                    </div>
                  </div>
                  {lines.length > 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="mt-2 h-9 px-2 text-danger"
                      aria-label={`Remove ${mealName} from request`}
                      onClick={() =>
                        setLines((current) => current.filter((entry) => entry.key !== line.key))
                      }
                    >
                      <Trash2 size={15} aria-hidden />
                      Remove this meal
                    </Button>
                  ) : null}
                </div>

                <div className="border-gold-200 ml-3 border-l-2 py-3 pr-3 pl-3 sm:ml-4 sm:py-4 sm:pr-4 sm:pl-4">
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <h4 className="text-[13px] leading-5 font-bold text-navy">Extras</h4>
                    <span className="text-[12px] leading-4 text-ink-muted">For this meal</span>
                  </div>
                  {meal?.extras.length ? (
                    <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                      {meal.extras.map((extra) => {
                        const selectedTotal = line.extras
                          .filter((entry) => entry.extraId === extra.id)
                          .reduce((sum, entry) => sum + entry.quantity, 0);
                        return (
                          <li
                            key={extra.id}
                            className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm"
                          >
                            <div className="relative flex items-start justify-between gap-2 border-b border-gold/25 bg-gradient-to-r from-gold-100/80 to-gold-50/40 px-3.5 py-2.5">
                              <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-gold" />
                              <p className="pl-1 text-[15px] leading-5 font-bold text-navy">
                                {extra.name}
                              </p>
                              <p className="shrink-0 rounded-full border border-gold/25 bg-surface/80 px-2.5 py-1 text-[12px] leading-4 font-semibold text-ink-muted">
                                {extra.hasPriceOptions ? "from " : ""}
                                {formatGhs(extra.priceGhs)}
                              </p>
                            </div>
                            <ul className="flex flex-col divide-y divide-line/80">
                              {extra.options.map((option) => {
                                const selected = line.extras.find(
                                  (entry) =>
                                    entry.extraId === extra.id && entry.optionId === option.id,
                                );
                                const count = selected?.quantity ?? 0;
                                const rowMax = extra.maxQuantity - selectedTotal + count;
                                return (
                                  <li
                                    key={option.id}
                                    className="flex items-center justify-between gap-2 py-2 pr-3 pl-5"
                                  >
                                    <span className="min-w-0 text-[13px] leading-5 text-ink">
                                      {option.label || extra.name} · {formatGhs(option.priceGhs)}
                                      {!extra.isAvailable || !option.isAvailable
                                        ? " · Sold out"
                                        : ""}
                                    </span>
                                    <div
                                      className="flex h-10 shrink-0 items-center rounded-xl border border-line bg-white p-0.5"
                                      aria-label={`Quantity of ${extra.name} ${option.label}`}
                                    >
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="size-9 px-0"
                                        aria-label={`Remove one ${extra.name} ${option.label}`}
                                        disabled={!selected}
                                        onClick={() =>
                                          updateLine(line.key, (current) => ({
                                            ...current,
                                            extras: current.extras
                                              .map((entry) =>
                                                entry.extraId === extra.id &&
                                                entry.optionId === option.id
                                                  ? { ...entry, quantity: entry.quantity - 1 }
                                                  : entry,
                                              )
                                              .filter((entry) => entry.quantity > 0),
                                          }))
                                        }
                                      >
                                        <Minus size={16} aria-hidden />
                                      </Button>
                                      <span
                                        className="min-w-8 text-center text-sm font-bold text-navy tabular-nums"
                                        aria-live="polite"
                                      >
                                        {count}
                                      </span>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="size-9 px-0"
                                        aria-label={`Add one ${extra.name} ${option.label}`}
                                        disabled={
                                          !extra.isAvailable ||
                                          !option.isAvailable ||
                                          selectedTotal >= extra.maxQuantity
                                        }
                                        onClick={() =>
                                          updateLine(line.key, (current) => {
                                            const existing = current.extras.find(
                                              (entry) =>
                                                entry.extraId === extra.id &&
                                                entry.optionId === option.id,
                                            );
                                            return {
                                              ...current,
                                              extras: existing
                                                ? current.extras.map((entry) =>
                                                    entry.extraId === extra.id &&
                                                    entry.optionId === option.id
                                                      ? {
                                                          ...entry,
                                                          quantity: Math.min(
                                                            entry.quantity + 1,
                                                            rowMax,
                                                          ),
                                                        }
                                                      : entry,
                                                  )
                                                : [
                                                    ...current.extras,
                                                    {
                                                      extraId: extra.id,
                                                      optionId: option.id,
                                                      quantity: 1,
                                                    },
                                                  ],
                                            };
                                          })
                                        }
                                      >
                                        <Plus size={16} aria-hidden />
                                      </Button>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="rounded-lg bg-navy-50 px-3 py-2 text-[13px] leading-5 text-ink-muted">
                      No extras available for this meal.
                    </p>
                  )}
                </div>

                {lines.length === 1 ? (
                  <div className="border-t border-line px-3 py-2 sm:px-4">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-9 px-2 text-danger"
                      onClick={onRemovePost}
                    >
                      <Trash2 size={15} aria-hidden />
                      {order.paymentMode === "COMMUNITY" ? "Remove post" : "Cancel order"}
                    </Button>
                    <p className="pl-2 text-[12px] leading-4 text-ink-muted">
                      You can&apos;t remove the only meal and keep this order.
                    </p>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>

        {quote.isError ? <FormAlert>{errorMessage(quote.error)}</FormAlert> : null}
        {quote.data ? (
          <>
            {quote.data.problems
              .filter((problem) => problem.code !== "INSUFFICIENT_STOCK" || !problem.mealId)
              .map((problem, index) => (
                <FormAlert key={`${problem.code}-${index}`}>{problem.message}</FormAlert>
              ))}
            <div className="flex items-center justify-between rounded-xl bg-navy-50 px-4 py-3">
              <span className="font-semibold text-navy">New total</span>
              <Price value={quote.data.totalGhs} size="detail" />
            </div>
          </>
        ) : null}
        {saveError ? <FormAlert>{saveError}</FormAlert> : null}
      </div>
    </Dialog>
  );
}
