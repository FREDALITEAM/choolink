import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { serverFetch } from "@/lib/api/server";
import { ApiError } from "@/lib/api/errors";
import type { MeDto } from "@/lib/api/types/auth";
import { ACCESS_COOKIE } from "./cookies";

/**
 * The signed-in user for a server layout, or null when signed out. A Server Component cannot refresh the session
 * (it cannot set cookies); the proxy sends visitors with only a refresh cookie through `/api/session/refresh` first.
 */
export const getMe = cache(async (): Promise<MeDto | null> => {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  try {
    return (await serverFetch<MeDto>("auth/me", { auth: true })).data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
});
