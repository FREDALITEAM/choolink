import type { Route } from "next";
import { safeNext } from "./next-path";

/** A validated same-site path as a typed route, for `router.replace` after sign-in. */
export function nextRoute(raw: string | null | undefined, fallback = "/"): Route {
  return safeNext(raw, fallback) as Route;
}
