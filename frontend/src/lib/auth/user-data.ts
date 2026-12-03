/**
 * Data kept in the browser that belongs to the signed-in person. It must not outlive their session on a shared phone:
 * the cart, the vendor application draft (it holds identity details), orders being paid for, delivery links (bearer
 * tokens) and per-order flags. Device preferences (order sound, push prompt, install prompt) stay.
 */
export const USER_DATA_CLEARED_EVENT = "cl:user-data-cleared";

const LOCAL_KEYS = ["cl_cart_v1", "cl_vendor_apply_draft"];
const LOCAL_PREFIXES = ["cl_thanked:", "cl_covered_seen:"];
const SESSION_KEYS = ["cl_buy_now_v1", "cl_last_order", "cl_paying_for", "cl:code-cooldown"];
const SESSION_PREFIXES = ["cl_delivery_link_"];

function sweep(storage: Storage, keys: string[], prefixes: string[]) {
  const all = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(
    (k): k is string => k !== null,
  );
  for (const key of all) {
    if (keys.includes(key) || prefixes.some((p) => key.startsWith(p))) storage.removeItem(key);
  }
}

/** Call on sign-out and when the session has ended. In-memory stores listen for the event and empty themselves first. */
export function clearUserData(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(USER_DATA_CLEARED_EVENT));
  try {
    sweep(window.localStorage, LOCAL_KEYS, LOCAL_PREFIXES);
    sweep(window.sessionStorage, SESSION_KEYS, SESSION_PREFIXES);
  } catch {
    // Storage can be unavailable (private mode, blocked site data); there is then nothing to clear.
  }
}
