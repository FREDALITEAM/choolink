"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { ApiError } from "@/lib/api/errors";
import { api } from "@/lib/api/client";
import type { FavouriteIdsDto, FavouriteKind } from "@/lib/api/types/engagement";
import { useSetting } from "@/lib/config/ConfigProvider";
import { useMe } from "@/features/auth/hooks";
import { toast } from "@/lib/toast";
import { PENDING_FAVOURITE_KEY, useFavouriteStore } from "./store";

export const favouriteKeys = {
  ids: (userId: string) => ["favourites", "ids", userId] as const,
  meals: (userId: string, page: number) => ["favourites", "meals", userId, page] as const,
  vendors: (userId: string, page: number) => ["favourites", "vendors", userId, page] as const,
};

function pathFor(kind: FavouriteKind, id: string) {
  return `favourites/${kind === "meal" ? "meals" : "vendors"}/${encodeURIComponent(id)}`;
}

function removePendingFavourite() {
  try {
    window.sessionStorage.removeItem(PENDING_FAVOURITE_KEY);
  } catch {
    // The pending intent is best-effort if browser storage is unavailable.
  }
}

function useIds(enabled: boolean) {
  const me = useMe();
  const userId = me.data?.id;
  const setIds = useFavouriteStore((state) => state.setIds);
  const activateUser = useFavouriteStore((state) => state.activateUser);
  const clear = useFavouriteStore((state) => state.clear);
  const query = useQuery({
    queryKey: favouriteKeys.ids(userId ?? ""),
    enabled: enabled && Boolean(userId),
    staleTime: 60_000,
    queryFn: async ({ signal }) =>
      (await api.get<FavouriteIdsDto>("favourites/ids", { signal })).data,
  });

  useEffect(() => {
    if (userId) activateUser(userId);
    else if (!me.isPending) clear();
  }, [activateUser, clear, me.isPending, userId]);

  useEffect(() => {
    if (query.data && userId) setIds(userId, query.data);
  }, [query.data, setIds, userId]);

  return { ...query, user: me.data, userPending: me.isPending };
}

export function useFavouriteIds() {
  const enabled = useSetting("favourites.enabled", false);
  return { enabled, ...useIds(enabled) };
}

/** Rehydrates saved ids at customer-app start and completes a heart tap saved before sign-in. */
export function useHydrateFavourites() {
  const featureEnabled = useSetting("favourites.enabled", false);
  const { data: user } = useMe();
  const queryClient = useQueryClient();
  const ids = useIds(featureEnabled);
  const setFavourite = useFavouriteStore((state) => state.setFavourite);
  const lastIdsError = useRef<unknown>(null);

  useEffect(() => {
    if (!ids.error || ids.error === lastIdsError.current) return;
    lastIdsError.current = ids.error;
    toast.error(ids.error);
  }, [ids.error]);

  useEffect(() => {
    if (!user || typeof window === "undefined") return;
    if (!featureEnabled) {
      removePendingFavourite();
      return;
    }
    if (ids.isPending || !ids.data) return;
    if (!ids.data.enabled) {
      removePendingFavourite();
      return;
    }
    let raw: string | null;
    try {
      raw = window.sessionStorage.getItem(PENDING_FAVOURITE_KEY);
    } catch (error) {
      toast.error(error);
      return;
    }
    if (!raw) return;

    let pending: { kind: FavouriteKind; id: string };
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        !("kind" in parsed) ||
        !("id" in parsed) ||
        (parsed.kind !== "meal" && parsed.kind !== "vendor") ||
        typeof parsed.id !== "string"
      ) {
        removePendingFavourite();
        return;
      }
      pending = { kind: parsed.kind, id: parsed.id };
    } catch {
      removePendingFavourite();
      return;
    }

    void api
      .put<void>(pathFor(pending.kind, pending.id))
      .then(() => {
        removePendingFavourite();
        setFavourite(user.id, pending.kind, pending.id, true);
        void queryClient.invalidateQueries({ queryKey: favouriteKeys.ids(user.id) });
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) {
          removePendingFavourite();
          return;
        }
        if (!(error instanceof ApiError) || !error.isNetwork) {
          removePendingFavourite();
        }
        toast.error(error);
      });
  }, [featureEnabled, ids.data, ids.isPending, queryClient, setFavourite, user]);
}

export function useFavourite(kind: FavouriteKind, id: string) {
  const router = useRouter();
  const featureEnabled = useSetting("favourites.enabled", false);
  const { data, user, userPending, isPending: idsPending } = useIds(featureEnabled);
  const setFavourite = useFavouriteStore((state) => state.setFavourite);
  const storeUserId = useFavouriteStore((state) => state.userId);
  const mealIds = useFavouriteStore((state) => state.mealIds);
  const vendorIds = useFavouriteStore((state) => state.vendorIds);
  const queryClient = useQueryClient();
  const [unavailable, setUnavailable] = useUnavailable(user?.id, kind, id, setFavourite);
  const saved =
    storeUserId === user?.id
      ? (kind === "meal" ? mealIds : vendorIds).includes(id)
      : (kind === "meal" ? data?.mealIds : data?.vendorIds)?.includes(id) ?? false;
  const mutation = useMutation({
    mutationFn: async (nextSaved: boolean) => {
      const path = pathFor(kind, id);
      return nextSaved ? api.put<void>(path) : api.delete<void>(path);
    },
    onMutate: async (nextSaved) => {
      if (!user) return;
      const queryKey = favouriteKeys.ids(user.id);
      const previous = queryClient.getQueryData<FavouriteIdsDto>(queryKey);
      const previousSaved = saved;
      // Update the render source before awaiting query cancellation so a tap is visible immediately.
      setFavourite(user.id, kind, id, nextSaved);
      await queryClient.cancelQueries({ queryKey });
      if (previous) {
        const key = kind === "meal" ? "mealIds" : "vendorIds";
        const ids = nextSaved
          ? [...new Set([...previous[key], id])]
          : previous[key].filter((value) => value !== id);
        queryClient.setQueryData(queryKey, { ...previous, [key]: ids });
      }
      return { previous, previousSaved, queryKey };
    },
    onError: (error, _nextSaved, context) => {
      if (context?.previous) queryClient.setQueryData(context.queryKey, context.previous);
      if (error instanceof ApiError && error.status === 404) {
        setUnavailable(true);
        return;
      }
      if (user && context) setFavourite(user.id, kind, id, context.previousSaved);
      toast.error(error);
    },
    onSettled: (_result, _error, _nextSaved, context) => {
      if (context) {
        void queryClient.invalidateQueries({ queryKey: context.queryKey });
        void queryClient.invalidateQueries({
          queryKey: ["favourites", kind === "meal" ? "meals" : "vendors"],
        });
      }
    },
  });

  function toggle() {
    if (
      !featureEnabled ||
      unavailable ||
      mutation.isPending ||
      userPending ||
      (Boolean(user) && idsPending)
    ) return;
    if (!user) {
      try {
        window.sessionStorage.setItem(PENDING_FAVOURITE_KEY, JSON.stringify({ kind, id }));
      } catch (error) {
        toast.error(error);
        return;
      }
      const next = `${window.location.pathname}${window.location.search}`;
      router.push(`/login?next=${encodeURIComponent(next)}` as Route);
      return;
    }
    if (!data?.enabled) return;
    mutation.mutate(!saved);
  }

  return {
    visible: featureEnabled && data?.enabled !== false && !unavailable,
    saved,
    pending: mutation.isPending || userPending || (Boolean(user) && (idsPending || !data)),
    toggle,
  };
}

function useUnavailable(
  userId: string | undefined,
  kind: FavouriteKind,
  id: string,
  setFavourite: (
    userId: string,
    kind: FavouriteKind,
    id: string,
    saved: boolean,
  ) => void,
): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(false);
  return [
    value,
    (next) => {
      setValue(next);
      if (next && userId) setFavourite(userId, kind, id, false);
    },
  ];
}
