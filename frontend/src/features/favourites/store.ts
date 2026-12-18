import { create } from "zustand";
import { USER_DATA_CLEARED_EVENT } from "@/lib/auth/user-data";

export const PENDING_FAVOURITE_KEY = "cl_pending_favourite";

type FavouriteState = {
  userId: string | null;
  enabled: boolean;
  mealIds: string[];
  vendorIds: string[];
  activateUser: (userId: string) => void;
  setIds: (
    userId: string,
    value: { enabled: boolean; mealIds: string[]; vendorIds: string[] },
  ) => void;
  setFavourite: (userId: string, kind: "meal" | "vendor", id: string, saved: boolean) => void;
  clear: () => void;
};

const empty = { userId: null, enabled: false, mealIds: [] as string[], vendorIds: [] as string[] };

export const useFavouriteStore = create<FavouriteState>((set) => ({
  ...empty,
  activateUser: (userId) =>
    set((state) => (state.userId === userId ? state : { ...empty, userId })),
  setIds: (userId, value) => set({ ...value, userId }),
  setFavourite: (userId, kind, id, saved) =>
    set((state) => {
      if (state.userId !== userId) return state;
      const field = kind === "meal" ? "mealIds" : "vendorIds";
      const current = state[field];
      return {
        [field]: saved
          ? current.includes(id)
            ? current
            : [...current, id]
          : current.filter((value) => value !== id),
      };
    }),
  clear: () => set(empty),
}));

if (typeof window !== "undefined") {
  window.addEventListener(USER_DATA_CLEARED_EVENT, () => {
    useFavouriteStore.getState().clear();
    try {
      window.sessionStorage.removeItem(PENDING_FAVOURITE_KEY);
    } catch {
      // Storage can be unavailable; the in-memory favourite state is still cleared.
    }
  });
}
