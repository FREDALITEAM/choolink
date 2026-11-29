"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { Laptop, LogOut } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { PasswordChecklist } from "@/components/shared/PasswordChecklist";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { useMe } from "@/features/auth/hooks";
import { passwordProblem } from "@/features/auth/password";
import { errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import type { DeviceSessionDto } from "@/lib/api/types/account";
import { formatRelative } from "@/lib/format/dates";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { BackLink } from "./BackLink";
import { useChangePassword, useLogoutEverywhere, useRevokeSession, useSessions } from "./hooks";

function deviceName(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";
  const os = /Android/i.test(userAgent)
    ? "Android"
    : /iPhone|iPad/i.test(userAgent)
      ? "iPhone or iPad"
      : /Windows/i.test(userAgent)
        ? "Windows"
        : /Mac OS/i.test(userAgent)
          ? "Mac"
          : /Linux/i.test(userAgent)
            ? "Linux"
            : null;
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Chrome\//.test(userAgent)
      ? "Chrome"
      : /Firefox\//.test(userAgent)
        ? "Firefox"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : null;
  if (os && browser) return `${browser} on ${os}`;
  return os ?? browser ?? userAgent.slice(0, 40);
}

function PasswordForm({ strong }: { strong: boolean }) {
  const change = useChangePassword();
  const [formError, setFormError] = useState<string | null>(null);
  const level = strong ? "strong" : "standard";
  // mirrors AuthController.changePassword() (administrators use the strong rule)
  const schema = z
    .object({
      currentPassword: z.string().min(1, "Enter your current password"),
      newPassword: z.string(),
    })
    .superRefine((v, ctx) => {
      const problem = passwordProblem(v.newPassword, level);
      if (problem) ctx.addIssue({ code: "custom", path: ["newPassword"], message: problem });
    });
  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    formState: { errors },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: "", newPassword: "" },
  });
  const newPassword = useWatch({ control, name: "newPassword" });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await change.mutateAsync(values);
      reset();
    } catch (error) {
      if (!applyApiErrors(error, setError, ["currentPassword", "newPassword"]))
        setFormError(errorMessage(error));
    }
  });

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <FormAlert>{formError}</FormAlert> : null}
      <FormField label="Current password" error={errors.currentPassword?.message}>
        {(c) => (
          <PasswordInput {...c} autoComplete="current-password" {...register("currentPassword")} />
        )}
      </FormField>
      <FormField label="New password" error={errors.newPassword?.message}>
        {(c) => <PasswordInput {...c} autoComplete="new-password" {...register("newPassword")} />}
      </FormField>
      <PasswordChecklist password={newPassword} level={level} />
      <Button type="submit" className="w-fit" loading={change.isPending} loadingLabel="Changing…">
        Change password
      </Button>
      <p className="text-[13px] leading-[18px] text-ink-muted">
        Changing it signs out your other devices.
      </p>
    </form>
  );
}

function SessionRow({ session, now }: { session: DeviceSessionDto; now: number | null }) {
  const revoke = useRevokeSession();
  return (
    <li className="flex items-center gap-3 py-3">
      <Laptop size={20} strokeWidth={1.75} aria-hidden className="shrink-0 text-navy" />
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
          {deviceName(session.userAgent)}
          {session.current ? <Badge tone="success">This device</Badge> : null}
        </p>
        <p className="text-[13px] leading-[18px] text-ink-muted">
          Last used {now !== null ? formatRelative(session.lastUsedAt, new Date(now)) : ""}
          {session.ipAddress ? ` · ${session.ipAddress}` : ""}
        </p>
      </div>
      {session.current ? null : (
        <Button
          variant="outline"
          size="sm"
          onClick={() => revoke.mutate(session.id)}
          loading={revoke.isPending}
          loadingLabel="Signing out…"
        >
          Sign out
        </Button>
      )}
    </li>
  );
}

export function SecurityView() {
  const router = useRouter();
  const me = useMe();
  const sessions = useSessions();
  const logoutAll = useLogoutEverywhere();
  const now = useNowMinute();
  const [confirmAll, setConfirmAll] = useState(false);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <BackLink />
      <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
        Password and devices
      </h1>

      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Change password</h2>
        <PasswordForm strong={Boolean(me.data?.isAdmin)} />
      </Card>

      <Card className="flex flex-col gap-2 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Signed-in devices</h2>
        {sessions.isPending ? (
          <Skeleton className="h-24" />
        ) : sessions.isError ? (
          <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {sessions.data.map((s) => (
              <SessionRow key={s.id} session={s} now={now} />
            ))}
          </ul>
        )}
        <Button variant="outline" className="mt-2 w-fit" onClick={() => setConfirmAll(true)}>
          <LogOut size={18} strokeWidth={1.75} aria-hidden />
          Sign out everywhere
        </Button>
      </Card>

      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title="Sign out on every device?"
        description="Including this one. You will need your password to sign in again."
        confirmLabel="Sign out everywhere"
        destructive
        loading={logoutAll.isPending}
        loadingLabel="Signing out…"
        onConfirm={() => logoutAll.mutate(undefined, { onSuccess: () => router.replace("/login") })}
      />
    </div>
  );
}
