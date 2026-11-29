export const NETWORK_FAILURE_EVENT = "cl:network-failure";
export const NETWORK_OK_EVENT = "cl:network-ok";

export function signalNetwork(ok: boolean) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(ok ? NETWORK_OK_EVENT : NETWORK_FAILURE_EVENT));
}
