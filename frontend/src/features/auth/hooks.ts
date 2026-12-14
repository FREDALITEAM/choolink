"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, sessionApi } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { EmailLinkSentDto, EmailVerifiedDto, MeDto, SessionDto } from "@/lib/api/types/auth";
import type { CodeSentDto } from "@/lib/api/types/config";
import { clearUserData } from "@/lib/auth/user-data";
import { disablePush } from "@/lib/pwa/push";
import { parseGhanaPhone } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { authKeys } from "./keys";
import { rememberCooldown } from "./resend";
import type { LoginInput, RegisterInput } from "./schemas";

/** The signed-in user, or null for a visitor. A 401 is an answer here, not an error. */
export function useMe() {
  return useQuery({
    queryKey: authKeys.me(),
    queryFn: async ({ signal }): Promise<MeDto | null> => {
      try {
        return (await sessionApi.get<MeDto>("me", { signal })).data;
      } catch (error) {
        if (error instanceof ApiError && error.key === "session_expired") return null;
        throw error;
      }
    },
  });
}

/** `identifier` may be a phone in any accepted format or an email; the API gets the canonical form. */
function toIdentifier(input: string): string {
  const value = input.trim();
  if (value.includes("@")) return value.toLowerCase();
  const phone = parseGhanaPhone(value);
  return phone.ok ? phone.e164 : value;
}

export function toE164(input: string): string {
  const phone = parseGhanaPhone(input);
  return phone.ok ? phone.e164 : input;
}

/** Signs in and puts the user in the cache. Forms show the error inline, so there is no error toast here. */
export function useLogin() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (input: LoginInput) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20_000);
      try {
        return await sessionApi.post<SessionDto>("login", {
          body: { identifier: toIdentifier(input.identifier), password: input.password },
          signal: controller.signal,
        });
      } catch (error) {
        if (controller.signal.aborted) {
          throw new ApiError({
            status: 0,
            code: "CLIENT_TIMEOUT",
            key: "timeout",
            message:
              "We couldn't confirm your sign-in because the request timed out. Check your connection and try again.",
          });
        }
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    },
    onSuccess: ({ data }) => queryClient.setQueryData(authKeys.me(), data.user),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useRegister() {
  const mutation = useMutation({
    mutationFn: async (input: RegisterInput) => {
      const phone = toE164(input.phone);
      const result = await api.post<CodeSentDto>("auth/register", {
        body: {
          firstName: input.firstName,
          lastName: input.lastName,
          phone,
          password: input.password,
        },
        noRedirect: true,
      });
      rememberCooldown(phone, result.data.resendAfterSeconds);
      return { ...result.data, phone };
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useVerifyPhone() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (input: { phone: string; code: string }) =>
      sessionApi.post<SessionDto>("verify", { body: input }),
    onSuccess: ({ data }) => queryClient.setQueryData(authKeys.me(), data.user),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

/** Asks for a new code and remembers the cooldown the backend reports. */
export function useResendCode(purpose: "PHONE_VERIFY" | "PASSWORD_RESET") {
  const mutation = useMutation({
    mutationFn: async (phone: string) => {
      const result = await api.post<CodeSentDto>("auth/resend-code", {
        body: { phone, purpose },
        noRedirect: true,
      });
      rememberCooldown(phone, result.data.resendAfterSeconds);
      return result.data;
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useForgotPassword() {
  const mutation = useMutation({
    mutationFn: async (phone: string) => {
      const result = await api.post<CodeSentDto>("auth/forgot-password", {
        body: { phone },
        noRedirect: true,
      });
      rememberCooldown(phone, result.data.resendAfterSeconds);
      return result.data;
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useResetPassword() {
  const mutation = useMutation({
    mutationFn: (input: { phone: string; code: string; newPassword: string }) =>
      api.post<void>("auth/reset-password", { body: input, noRedirect: true }),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useActivate() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (input: { token: string; password: string }) =>
      sessionApi.post<SessionDto>("activate", { body: input }),
    onSuccess: ({ data }) => queryClient.setQueryData(authKeys.me(), data.user),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useLogout() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      void disablePush({ bestEffort: true });
      return sessionApi.post<void>("logout");
    },
    onSuccess: () => {
      clearUserData();
      queryClient.clear();
      queryClient.setQueryData(authKeys.me(), null);
      toast.success("You're signed out.");
      if (typeof window !== "undefined") window.location.replace("/login");
    },
    onError: (error) => toast.error(error),
  });
  return { mutate: mutation.mutate, isPending: mutation.isPending };
}

/** Confirms an e-mail address with the token from the link (works signed out). */
export function useVerifyEmail() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (token: string) =>
      (await api.post<EmailVerifiedDto>("auth/verify-email", { body: { token } })).data,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: authKeys.me() }),
  });
  return {
    mutate: mutation.mutate,
    isPending: mutation.isPending,
    isSuccess: mutation.isSuccess,
    error: mutation.error,
    data: mutation.data,
  };
}

/** Signed in: sends the confirmation link again. A 429 (`code_resend_too_soon`) carries the API's own wording. */
export function useResendEmailLink() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => await api.post<EmailLinkSentDto>("auth/verify-email/resend"),
    onSuccess: ({ data, message }) => {
      if (data.sent) toast.success(message || "We sent you a new link.");
      else {
        toast.info(message);
        void queryClient.invalidateQueries({ queryKey: authKeys.me() });
      }
    },
    onError: (error) => toast.error(error),
  });
  return { mutate: mutation.mutate, isPending: mutation.isPending, isSuccess: mutation.isSuccess };
}
