"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { CategoryDto, DeliveryZoneDto, MealDto } from "@/lib/api/types/marketplace";
import type {
  AnalyticsPeriod,
  DispatchResultDto,
  ManualStatus,
  MealInput,
  PayoutBanksDto,
  PayoutInput,
  PrivateVendorDto,
  StaffListDto,
  VendorAnalyticsDto,
  VendorDebtBalanceDto,
  VendorOrderDto,
  VendorProfileInput,
  VendorPayoutsDto,
  VendorReliabilityDto,
  VendorInsightsDto,
  ZoneInput,
} from "@/lib/api/types/vendor";
import type { OrderStatus } from "@/lib/api/types/order";
import type { HourRangeDto } from "@/lib/format/hours";
import { marketKeys } from "@/features/marketplace/hooks";
import { pollingOptions } from "@/lib/hooks/polling";
import { toast } from "@/lib/toast";
import { authKeys } from "@/features/auth/keys";
import { useAcknowledgeVendorOrderNotifications } from "@/features/notifications/hooks";
import { currentServerTimeMs } from "@/lib/time/server-clock";

/** Every key starts with the workspace id, so switching workspace never shows the other vendor's data. */
export const vendorKeys = {
  all: ["vendor"] as const,
  mine: (vendorId: string) => [...vendorKeys.all, vendorId, "mine"] as const,
  balance: (vendorId: string) => [...vendorKeys.all, vendorId, "balance"] as const,
  payouts: (vendorId: string, range: AnalyticsRange) =>
    [...vendorKeys.all, vendorId, "payouts", range] as const,
  notificationSettings: (vendorId: string) =>
    [...vendorKeys.all, vendorId, "notification-settings"] as const,
  orders: (vendorId: string) => [...vendorKeys.all, vendorId, "orders"] as const,
  orderList: (
    vendorId: string,
    bucket: OrderBucket,
    page: number,
    q: string,
    date: string,
    status?: OrderStatus,
  ) => [...vendorKeys.orders(vendorId), "list", bucket, page, q, date, status ?? "all"] as const,
  order: (vendorId: string, id: string) => [...vendorKeys.orders(vendorId), "detail", id] as const,
  meals: (vendorId: string) => [...vendorKeys.all, vendorId, "meals"] as const,
  meal: (vendorId: string, id: string) => [...vendorKeys.meals(vendorId), id] as const,
  staff: (vendorId: string) => [...vendorKeys.all, vendorId, "staff"] as const,
  analytics: (vendorId: string, range: AnalyticsRange) =>
    [...vendorKeys.all, vendorId, "analytics", range] as const,
  insights: (vendorId: string, range: string) =>
    [...vendorKeys.all, vendorId, "insights", range] as const,
  reliability: (vendorId: string) => [...vendorKeys.all, vendorId, "reliability"] as const,
  banks: ["payout", "banks"] as const,
  categories: ["marketplace", "categories"] as const,
};

export type OrderBucket = "new" | "active" | "history";
export type AnalyticsRange = { period: AnalyticsPeriod; from?: string; to?: string };
export type InsightsRange = "today" | "week" | "month" | "last30";
export type VendorNotificationSettingsDto = {
  enabled: boolean;
  blockedByChooLink: boolean;
  blockedReason: string | null;
  platformOff: boolean;
  smsWillBeSent: boolean;
  alwaysOn: boolean;
};

export function useVendorNotificationSettings(vendorId: string) {
  return useQuery({
    queryKey: vendorKeys.notificationSettings(vendorId),
    queryFn: async ({ signal }) =>
      (await api.get<VendorNotificationSettingsDto>("vendor/notification-settings", { signal }))
        .data,
  });
}

export function useVendorInsights(vendorId: string, range: InsightsRange = "last30") {
  return useQuery({
    queryKey: vendorKeys.insights(vendorId, range),
    queryFn: async ({ signal }) =>
      (
        await api.get<VendorInsightsDto>("vendor/insights", {
          query: { period: range },
          signal,
        })
      ).data,
  });
}

export function useSetVendorOrderSms(vendorId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (newOrderSms: boolean) =>
      (
        await api.patch<VendorNotificationSettingsDto>("vendor/notification-settings", {
          body: { newOrderSms },
        })
      ).data,
    onSuccess: (settings) => {
      queryClient.setQueryData(vendorKeys.notificationSettings(vendorId), settings);
      void queryClient.invalidateQueries({ queryKey: vendorKeys.mine(vendorId) });
      toast.success(settings.smsWillBeSent ? "Order SMS enabled." : "Order SMS disabled.");
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

/* ---------------------------------------------------------------- profile */

/** The workspace's own vendor. `refreshMs` re-asks the API now and then, because the open state follows the clock. */
export function useMyVendor(vendorId: string, refreshMs?: number) {
  return useQuery({
    queryKey: vendorKeys.mine(vendorId),
    queryFn: async ({ signal }) => (await api.get<PrivateVendorDto>("vendor", { signal })).data,
    staleTime: 15_000,
    ...(refreshMs ? pollingOptions(refreshMs) : {}),
  });
}

export function useVendorPayouts(vendorId: string, range: AnalyticsRange, enabled = true) {
  return useQuery({
    queryKey: vendorKeys.payouts(vendorId, range),
    queryFn: async ({ signal }) =>
      (
        await api.get<VendorPayoutsDto>("vendor/payouts", {
          query: { period: range.period, from: range.from, to: range.to },
          signal,
        })
      ).data,
    enabled,
  });
}

export function useVendorBalance(vendorId: string, enabled = true) {
  return useQuery({
    queryKey: vendorKeys.balance(vendorId),
    queryFn: async ({ signal }) =>
      (await api.get<VendorDebtBalanceDto>("vendor/balance", { signal })).data,
    enabled,
    refetchOnWindowFocus: true,
  });
}

/** Writes that answer with the whole vendor (profile, availability, hours, payout, resubmit, logo/cover upload). */
function useVendorWrite<Input>(
  vendorId: string,
  request: (input: Input) => Promise<PrivateVendorDto>,
  success?: string,
  refreshMarketplace = false,
) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: request,
    onSuccess: async (vendor) => {
      queryClient.setQueryData(vendorKeys.mine(vendorId), vendor);
      if (refreshMarketplace) {
        await queryClient.invalidateQueries({ queryKey: marketKeys.all });
      }
      if (success) toast.success(success);
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useSetAvailability(vendorId: string) {
  return useVendorWrite(
    vendorId,
    async (input: { manualStatus?: ManualStatus; acceptingOrders?: boolean }) =>
      (await api.patch<PrivateVendorDto>("vendor/availability", { body: input })).data,
    undefined,
    true,
  );
}

export function useUpdateProfile(vendorId: string) {
  return useVendorWrite(
    vendorId,
    async (input: Partial<VendorProfileInput>) =>
      (await api.patch<PrivateVendorDto>("vendor", { body: input })).data,
    "Storefront saved.",
  );
}

export function useSetHours(vendorId: string) {
  return useVendorWrite(
    vendorId,
    async (hours: HourRangeDto[]) =>
      (await api.put<PrivateVendorDto>("vendor/hours", { body: { hours } })).data,
    "Opening hours saved.",
    true,
  );
}

/**
 * Writes that answer with something else (a zone) or nothing (zone and image removal): the vendor is fetched again, and
 * the returned promise waits for it so the page shows the new state when the toast appears.
 */
function useVendorRefetchWrite<Input>(
  vendorId: string,
  request: (input: Input) => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: request,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: vendorKeys.mine(vendorId) }),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

// mirrors VendorService.saveZone(): the answer is the zone (zoneDto), not the vendor
export function useSaveZone(vendorId: string) {
  return useVendorRefetchWrite(vendorId, async ({ id, ...input }: ZoneInput & { id?: string }) =>
    id
      ? api.patch<DeliveryZoneDto>(`vendor/zones/${id}`, { body: input })
      : api.post<DeliveryZoneDto>("vendor/zones", { body: input }),
  );
}

export function useRemoveVendorImage(vendorId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (kind: "logo" | "cover") => api.delete<unknown>(`vendor/${kind}`),
    onSuccess: async (_data, kind) => {
      await queryClient.invalidateQueries({ queryKey: vendorKeys.mine(vendorId) });
      if (kind === "logo") {
        await queryClient.invalidateQueries({ queryKey: authKeys.me() });
      }
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

/** The owner's password is required: changing where the money goes is the most sensitive thing a store can do. */
export function useSetPayout(vendorId: string) {
  return useVendorWrite(
    vendorId,
    async (input: PayoutInput & { currentPassword: string }) =>
      (await api.put<PrivateVendorDto>("vendor/payout", { body: input })).data,
  );
}

/** Withdraws a payout account change that ChooLink has not checked yet. */
export function useWithdrawPayoutChange(vendorId: string) {
  return useVendorWrite(
    vendorId,
    async () => (await api.delete<PrivateVendorDto>("vendor/payout/pending")).data,
    "Payout change withdrawn. Payouts still go to your current account.",
  );
}

export function useResubmit(vendorId: string) {
  return useVendorWrite(
    vendorId,
    async (acceptance?: { acceptRefundPolicy: true; refundPolicyVersion: number }) =>
      (await api.post<PrivateVendorDto>("vendor/resubmit", acceptance ? { body: acceptance } : {}))
        .data,
    "Sent back to ChooLink for review.",
  );
}

export function usePayoutBanks(enabled = true) {
  return useQuery({
    queryKey: vendorKeys.banks,
    queryFn: async ({ signal }) => (await api.get<PayoutBanksDto>("payout/banks", { signal })).data,
    staleTime: 60 * 60_000,
    // Paystack can be slow to answer; one retry keeps the wait short before the error state shows.
    retry: 1,
    enabled,
  });
}

/* ----------------------------------------------------------------- orders */

/**
 * One bucket of the order board. Polled every 12 seconds while visible, at once on focus, return or reconnect, and more
 * slowly after repeated failures (see pollingOptions). History is not polled.
 */
export function useVendorOrders(
  vendorId: string,
  bucket: OrderBucket,
  page = 1,
  enabled = true,
  filters: { q?: string; date?: string; status?: OrderStatus } = {},
) {
  const q = filters.q?.trim() ?? "";
  const date = filters.date ?? "";
  const status = filters.status;
  return useQuery({
    queryKey: vendorKeys.orderList(vendorId, bucket, page, q, date, status),
    queryFn: ({ signal }) =>
      api.get<VendorOrderDto[]>("vendor/orders", {
        query: {
          bucket,
          page,
          limit: bucket === "history" ? 20 : 50,
          ...(q ? { q } : {}),
          ...(date ? { date } : {}),
          ...(status ? { status } : {}),
        },
        signal,
      }),
    ...(bucket === "history" ? {} : pollingOptions(bucket === "new" ? 10_000 : 12_000)),
    enabled,
  });
}

export function useVendorOrder(vendorId: string, id: string) {
  return useQuery({
    queryKey: vendorKeys.order(vendorId, id),
    queryFn: async ({ signal }) =>
      (await api.get<VendorOrderDto>(`vendor/orders/${id}`, { signal })).data,
    ...pollingOptions(10_000),
  });
}

export type OrderAction =
  | { type: "accept" }
  | { type: "reject"; reason: string }
  | { type: "cancel"; reason: string }
  | { type: "cancellation"; approve: boolean; note?: string }
  | { type: "preparing" }
  | { type: "ready" }
  | { type: "attempt-failed"; note: string }
  | { type: "redispatch" }
  | { type: "complete"; code: string; orderNumber?: string }
  | { type: "delivered" };

/** Runs one action on an order, then shows the API's answer (it decides what is allowed) and refreshes the board. */
export function useOrderAction(vendorId: string, orderId: string) {
  const queryClient = useQueryClient();
  const { acknowledge } = useAcknowledgeVendorOrderNotifications(vendorId, orderId);
  const mutation = useMutation({
    mutationFn: async ({ type, ...body }: OrderAction) =>
      (await api.post<VendorOrderDto>(`vendor/orders/${orderId}/${type}`, { body })).data,
    onSuccess: (order) => {
      queryClient.setQueryData(vendorKeys.order(vendorId, orderId), order);
      const snapshotAt = new Date(currentServerTimeMs()).toISOString();
      void acknowledge(snapshotAt).catch(() => undefined);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: vendorKeys.orders(vendorId) });
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useDispatch(vendorId: string, orderId: string) {
  const queryClient = useQueryClient();
  const { acknowledge } = useAcknowledgeVendorOrderNotifications(vendorId, orderId);
  const mutation = useMutation({
    mutationFn: async (body: { deliveryGuyName: string; deliveryGuyPhone: string }) =>
      (await api.post<DispatchResultDto>(`vendor/orders/${orderId}/dispatch`, { body })).data,
    onSuccess: (result) => {
      queryClient.setQueryData(vendorKeys.order(vendorId, orderId), result.order);
      const snapshotAt = new Date(currentServerTimeMs()).toISOString();
      void acknowledge(snapshotAt).catch(() => undefined);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: vendorKeys.orders(vendorId) });
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

/* ------------------------------------------------------------------- menu */

export function useCategories() {
  return useQuery({
    queryKey: vendorKeys.categories,
    queryFn: async ({ signal }) =>
      (await api.get<CategoryDto[]>("marketplace/categories", { signal })).data,
    staleTime: 10 * 60_000,
  });
}

/** The whole menu, archived meals included; the page splits it into tabs. */
export function useMeals(vendorId: string) {
  return useQuery({
    queryKey: vendorKeys.meals(vendorId),
    queryFn: async ({ signal }) =>
      (await api.get<MealDto[]>("vendor/meals", { query: { includeArchived: true }, signal })).data,
  });
}

export function useMeal(vendorId: string, id: string) {
  return useQuery({
    queryKey: vendorKeys.meal(vendorId, id),
    queryFn: async ({ signal }) => (await api.get<MealDto>(`vendor/meals/${id}`, { signal })).data,
  });
}

/** Puts a meal the API answered with into the detail cache and the menu list. */
export function useStoreMeal(vendorId: string) {
  const queryClient = useQueryClient();
  return (answer: MealDto) => {
    // MenuService.get() answers without categoryName; keep the name already known for the same category.
    const known = queryClient
      .getQueryData<MealDto[]>(vendorKeys.meals(vendorId))
      ?.find((m) => m.categoryId === answer.categoryId && m.categoryName);
    const meal = answer.categoryName
      ? answer
      : { ...answer, categoryName: known?.categoryName ?? null };
    queryClient.setQueryData(vendorKeys.meal(vendorId, meal.id), meal);
    queryClient.setQueryData<MealDto[]>(vendorKeys.meals(vendorId), (list) =>
      list
        ? list.some((m) => m.id === meal.id)
          ? list.map((m) => (m.id === meal.id ? meal : m))
          : [...list, meal]
        : list,
    );
  };
}

export function useSaveMeal(vendorId: string) {
  const store = useStoreMeal(vendorId);
  const mutation = useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: MealInput }) =>
      (id
        ? await api.patch<MealDto>(`vendor/meals/${id}`, { body: input })
        : await api.post<MealDto>("vendor/meals", { body: input })
      ).data,
    onSuccess: store,
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

/**
 * Sold-out switch for a meal, applied at once and rolled back with a toast when the API refuses. Several meals can be
 * switched at the same time, so the pending state is per meal.
 */
export function useMealAvailability(vendorId: string) {
  const queryClient = useQueryClient();
  const store = useStoreMeal(vendorId);
  const mutation = useMutation({
    mutationFn: async ({ meal, isAvailable }: { meal: MealDto; isAvailable: boolean }) =>
      (await api.patch<MealDto>(`vendor/meals/${meal.id}/availability`, { body: { isAvailable } }))
        .data,
    onMutate: ({ meal, isAvailable }) => {
      store({ ...meal, isAvailable });
      return { meal };
    },
    onError: (error, _vars, context) => {
      if (context) store(context.meal);
      toast.error(error);
    },
    onSuccess: store,
    onSettled: () => queryClient.invalidateQueries({ queryKey: vendorKeys.meals(vendorId) }),
  });
  return mutation.mutate;
}

export function useExtraAvailability(vendorId: string) {
  const store = useStoreMeal(vendorId);
  const mutation = useMutation({
    mutationFn: async ({
      meal,
      extraId,
      isAvailable,
    }: {
      meal: MealDto;
      extraId: string;
      isAvailable: boolean;
    }) =>
      (
        await api.patch<MealDto>(`vendor/meals/${meal.id}/extras/${extraId}/availability`, {
          body: { isAvailable },
        })
      ).data,
    onMutate: ({ meal, extraId, isAvailable }) => {
      store({
        ...meal,
        extras: meal.extras.map((e) => (e.id === extraId ? { ...e, isAvailable } : e)),
      });
      return { meal };
    },
    onError: (error, _vars, context) => {
      if (context) store(context.meal);
      toast.error(error);
    },
    onSuccess: store,
  });
  return mutation.mutate;
}

export function useExtraOptionAvailability(vendorId: string) {
  const queryClient = useQueryClient();
  const store = useStoreMeal(vendorId);
  const mutation = useMutation({
    mutationFn: async ({
      meal,
      extraId,
      optionId,
      isAvailable,
    }: {
      meal: MealDto;
      extraId: string;
      optionId: string;
      isAvailable: boolean;
    }) =>
      (
        await api.patch<MealDto>(
          `vendor/meals/${meal.id}/extras/${extraId}/options/${optionId}/availability`,
          { body: { isAvailable } },
        )
      ).data,
    onMutate: ({ meal, extraId, optionId, isAvailable }) => {
      store({
        ...meal,
        extras: meal.extras.map((extra) =>
          extra.id === extraId
            ? {
                ...extra,
                options: extra.options.map((option) =>
                  option.id === optionId ? { ...option, isAvailable } : option,
                ),
              }
            : extra,
        ),
      });
      return { meal };
    },
    onError: (error, _vars, context) => {
      if (context) store(context.meal);
      toast.error(error);
    },
    onSuccess: store,
    onSettled: () => queryClient.invalidateQueries({ queryKey: vendorKeys.meals(vendorId) }),
  });
  return mutation.mutate;
}

export function useArchiveMeal(vendorId: string) {
  const store = useStoreMeal(vendorId);
  const mutation = useMutation({
    mutationFn: async ({ id, restore }: { id: string; restore: boolean }) =>
      (restore
        ? await api.post<MealDto>(`vendor/meals/${id}/restore`)
        : await api.delete<MealDto>(`vendor/meals/${id}`)
      ).data,
    onSuccess: (meal) => {
      store(meal);
      toast.success(
        meal.isArchived ? `${meal.name} archived.` : `${meal.name} is back on the menu.`,
      );
    },
    onError: (error) => toast.error(error),
  });
  return {
    mutateAsync: mutation.mutateAsync,
    isPending: mutation.isPending,
    variables: mutation.variables,
  };
}

/* ------------------------------------------------------------ staff, data */

export function useStaff(vendorId: string) {
  return useQuery({
    queryKey: vendorKeys.staff(vendorId),
    queryFn: async ({ signal }) => (await api.get<StaffListDto>("vendor/staff", { signal })).data,
  });
}

/** Sends an invitation. The answer is the same whether or not the number has an account, so it never reveals who uses it. */
export function useAddStaff(vendorId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (phone: string) =>
      api.post<StaffListDto>("vendor/staff", { body: { phone } }),
    onSuccess: ({ data }) => queryClient.setQueryData(vendorKeys.staff(vendorId), data),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useCancelStaffInvite(vendorId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (id: string) =>
      (await api.delete<StaffListDto>(`vendor/staff/invites/${id}`)).data,
    onSuccess: (data) => {
      queryClient.setQueryData(vendorKeys.staff(vendorId), data);
      toast.success("Invitation cancelled.");
    },
    onError: (error) => toast.error(error),
  });
  return { mutate: mutation.mutate, isPending: mutation.isPending, variables: mutation.variables };
}

export function useRemoveStaff(vendorId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (id: string) => api.delete<unknown>(`vendor/staff/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: vendorKeys.staff(vendorId) });
      toast.success("Removed from your workspace.");
    },
    onError: (error) => toast.error(error),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useVendorAnalytics(vendorId: string, range: AnalyticsRange, enabled = true) {
  return useQuery({
    queryKey: vendorKeys.analytics(vendorId, range),
    queryFn: async ({ signal }) =>
      (
        await api.get<VendorAnalyticsDto>("vendor/analytics", {
          query: { period: range.period, from: range.from, to: range.to },
          signal,
        })
      ).data,
    enabled,
    placeholderData: (previous) => previous,
  });
}

export function useVendorReliability(vendorId: string) {
  return useQuery({
    queryKey: vendorKeys.reliability(vendorId),
    queryFn: async ({ signal }) =>
      (await api.get<VendorReliabilityDto>("vendor/reliability", { signal })).data,
  });
}
