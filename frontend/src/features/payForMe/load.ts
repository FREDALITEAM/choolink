import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import type { PayLinkViewDto } from "@/lib/api/types/community";

export type PayLinkLoad =
  { kind: "ok"; view: PayLinkViewDto } | { kind: "invalid" } | { kind: "error"; message: string };

const TOKEN = /^[A-Za-z0-9_-]{30,60}$/;

/**
 * The payer view of a Pay for Me link, never cached (it changes the moment someone pays). `cache()` makes the metadata and the
 * page share one request, so one visit counts as one open.
 */
export const loadPayLink = cache(async (token: string): Promise<PayLinkLoad> => {
  await connection();
  if (!TOKEN.test(token)) return { kind: "invalid" };
  try {
    const { data } = await serverFetch<PayLinkViewDto>(`pay/${token}`, {
      cache: "no-store",
      forwardClientIp: true,
    });
    return { kind: "ok", view: data };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { kind: "invalid" };
    return {
      kind: "error",
      message:
        error instanceof ApiError ? error.message : "Something went wrong. Please try again.",
    };
  }
});
