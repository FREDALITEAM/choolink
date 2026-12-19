"use client";

import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/errors";
import { Toaster } from "@/components/ui/Toaster";
import { SessionRefresh } from "@/components/shared/SessionRefresh";
import { ThemeRuntime } from "@/lib/theme/theme";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        retry: (failureCount, error) => {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
          return failureCount < 1;
        },
      },
    },
  });
}

// TanStack only watches `visibilitychange`. Window focus counts too (a desktop vendor switching back from another app),
// so polled screens refetch at once in both cases.
if (typeof window !== "undefined") {
  focusManager.setEventListener((handleFocus) => {
    const onChange = () => handleFocus();
    window.addEventListener("visibilitychange", onChange, false);
    window.addEventListener("focus", onChange, false);
    return () => {
      window.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("focus", onChange);
    };
  });
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <SessionRefresh />
      <ThemeRuntime />
      <Toaster />
    </QueryClientProvider>
  );
}
