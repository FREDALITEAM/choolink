"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, sessionApi } from "@/lib/api/client";
import type { AddressDto, DeviceSessionDto } from "@/lib/api/types/account";
import type { MeDto } from "@/lib/api/types/auth";
import type { CodeSentDto } from "@/lib/api/types/config";
import { toast } from "@/lib/toast";
import { authKeys } from "@/features/auth/keys";

export const accountKeys = {
  addresses: () => ["account", "addresses"] as const,
  sessions: () => ["account", "sessions"] as const,
};

export const MAX_ADDRESSES = 10;

export function useAddresses(enabled = true) {
  return useQuery({
    queryKey: accountKeys.addresses(),
    enabled,
    queryFn: async ({ signal }) =>
      (await api.get<AddressDto[]>("account/addresses", { signal })).data,
  });
}

// mirrors readAddress() in account.controller.ts
export type AddressInput = {
  label: string;
  town?: string | null;
  area: string;
  landmark: string | null;
  directions?: string | null;
  recipientPhone: string | null;
  isDefault: boolean;
};

export function useSaveAddress() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: AddressInput }) =>
      id
        ? (await api.patch<AddressDto>(`account/addresses/${id}`, { body: input })).data
        : (await api.post<AddressDto>("account/addresses", { body: input })).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.addresses() }),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useDeleteAddress() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (id: string) => api.delete<void>(`account/addresses/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.addresses() });
      toast.success("Address removed.");
    },
    onError: (error) => toast.error(error),
  });
  return { mutate: mutation.mutate, isPending: mutation.isPending };
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (input: {
      firstName: string;
      lastName: string;
      email: string | null;
      communityDisplayName: string | null;
    }) => (await api.patch<MeDto>("account/profile", { body: input })).data,
    onSuccess: (me) => {
      queryClient.setQueryData(authKeys.me(), me);
      toast.success("Profile saved.");
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useRemoveAvatar() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => api.delete<void>("account/avatar"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: authKeys.me() });
      toast.success("Photo removed.");
    },
    onError: (error) => toast.error(error),
  });
  return { mutate: mutation.mutate, isPending: mutation.isPending };
}

export function useRequestPhoneChange() {
  const mutation = useMutation({
    mutationFn: async (phone: string) =>
      (await api.post<CodeSentDto>("account/phone", { body: { phone } })).data,
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useConfirmPhoneChange() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (code: string) =>
      (await api.post<MeDto>("account/phone/confirm", { body: { code } })).data,
    onSuccess: (me) => {
      queryClient.setQueryData(authKeys.me(), me);
      toast.success("Phone number changed.");
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useChangePassword() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      api.post<void>("auth/change-password", { body: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.sessions() });
      toast.success("Password changed. Your other devices were signed out.");
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useSessions() {
  return useQuery({
    queryKey: accountKeys.sessions(),
    queryFn: async ({ signal }) =>
      (await api.get<DeviceSessionDto[]>("auth/sessions", { signal })).data,
  });
}

export function useRevokeSession() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (id: string) => api.delete<void>(`auth/sessions/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.sessions() });
      toast.success("That device is signed out.");
    },
    onError: (error) => toast.error(error),
  });
  return { mutate: mutation.mutate, isPending: mutation.isPending };
}

/** Signs out every device: the API revokes all sessions, then this browser's cookies are cleared. */
export function useLogoutEverywhere() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      await api.post<void>("auth/logout-all");
      await sessionApi.post<void>("logout").catch(() => undefined);
    },
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(authKeys.me(), null);
      toast.success("You're signed out on every device.");
    },
    onError: (error) => toast.error(error),
  });
  return { mutate: mutation.mutate, isPending: mutation.isPending };
}
