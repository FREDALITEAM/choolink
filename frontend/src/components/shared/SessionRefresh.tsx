"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ACCESS_EXPIRY_COOKIE } from "@/lib/auth/session-cookies";
import { clearUserData } from "@/lib/auth/user-data";

const REFRESH_BEFORE_EXPIRY_MS = 60_000;
const RETRY_DELAY_MS = 15_000;
const MAX_RETRY_DELAY_MS = 60_000;
const COOKIE_CHECK_INTERVAL_MS = 15_000;

function accessExpiresAt(): number | null {
  const prefix = `${ACCESS_EXPIRY_COOKIE}=`;
  const value = document.cookie
    .split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(prefix))
    ?.slice(prefix.length);
  if (!value) return null;
  const expiresAt = Number(value);
  return Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : null;
}

export function SessionRefresh() {
  const router = useRouter();
  const queryClient = useQueryClient();

  useEffect(() => {
    let stopped = false;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let scheduledExpiry: number | null = null;
    let refreshing = false;
    let retryDelay = RETRY_DELAY_MS;

    const schedule = () => {
      const expiresAt = accessExpiresAt();
      if (expiresAt === null) {
        if (scheduledExpiry === null) return;
        scheduledExpiry = null;
        if (expiryTimer) clearTimeout(expiryTimer);
        if (retryTimer) clearTimeout(retryTimer);
        return;
      }
      if (expiresAt <= Date.now() + REFRESH_BEFORE_EXPIRY_MS) {
        if (expiresAt === scheduledExpiry) return;
        scheduledExpiry = expiresAt;
        if (expiryTimer) clearTimeout(expiryTimer);
        if (retryTimer) clearTimeout(retryTimer);
        expiryTimer = setTimeout(() => void refresh(), 0);
        return;
      }
      if (expiresAt === scheduledExpiry) return;
      scheduledExpiry = expiresAt;
      if (expiryTimer) clearTimeout(expiryTimer);
      if (retryTimer) clearTimeout(retryTimer);
      expiryTimer = setTimeout(
        () => void refresh(),
        Math.max(0, expiresAt - Date.now() - REFRESH_BEFORE_EXPIRY_MS),
      );
    };

    const refresh = async () => {
      if (stopped || refreshing || accessExpiresAt() === null) return;
      refreshing = true;
      try {
        const response = await fetch("/api/session/refresh", {
          method: "POST",
          headers: { "X-CL-Client": "web" },
          cache: "no-store",
        });
        if (response.ok) {
          retryDelay = RETRY_DELAY_MS;
          scheduledExpiry = null;
          schedule();
          return;
        }
        if (response.status === 401) {
          clearUserData();
          queryClient.clear();
          const { pathname, search } = window.location;
          if (pathname !== "/login") {
            router.replace(`/login?next=${encodeURIComponent(pathname + search)}`);
          }
          return;
        }
        console.error(`Session refresh failed with status ${response.status}; retrying.`);
      } catch (error) {
        console.error("Session refresh request failed; retrying.", error);
      } finally {
        refreshing = false;
      }
      if (!stopped) {
        retryTimer = setTimeout(() => void refresh(), retryDelay);
        retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY_MS);
      }
    };

    const checkTimer = setInterval(schedule, COOKIE_CHECK_INTERVAL_MS);
    schedule();
    window.addEventListener("focus", schedule);
    document.addEventListener("visibilitychange", schedule);

    return () => {
      stopped = true;
      if (expiryTimer) clearTimeout(expiryTimer);
      if (retryTimer) clearTimeout(retryTimer);
      clearInterval(checkTimer);
      window.removeEventListener("focus", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [queryClient, router]);

  return null;
}
