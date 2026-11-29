import { errorMessage } from "@/lib/api/errors";

export type ToastTone = "success" | "error" | "info";
export type ToastItem = { id: number; tone: ToastTone; message: string };

const DISMISS_AFTER_MS = 5000;
const MAX_VISIBLE = 3;

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function subscribeToasts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getToasts = () => items;
const NO_TOASTS: ToastItem[] = [];
export const getServerToasts = () => NO_TOASTS;

export function dismissToast(id: number) {
  items = items.filter((item) => item.id !== id);
  emit();
}

function push(tone: ToastTone, message: string) {
  const id = nextId++;
  items = [...items, { id, tone, message }].slice(-MAX_VISIBLE);
  emit();
  setTimeout(() => dismissToast(id), DISMISS_AFTER_MS);
}

/** The single entry point for feedback after a mutation. Success text must only be sent once the API has confirmed. */
export const toast = {
  success: (message: string) => push("success", message),
  info: (message: string) => push("info", message),
  error: (error: unknown) => push("error", errorMessage(error)),
};
