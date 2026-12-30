"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  Bell,
  KeyRound,
  LogOut,
  MailOpen,
  MapPin,
  Monitor,
  Moon,
  Package,
  Phone,
  ShieldCheck,
  Sun,
  Store,
  Download,
  Share,
} from "lucide-react";
import { ImageUploader } from "@/components/shared/ImageUploader";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLogout, useMe } from "@/features/auth/hooks";
import { authKeys } from "@/features/auth/keys";
import { errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import type { MeDto } from "@/lib/api/types/auth";
import { formatPhone } from "@/lib/format/phone";
import { EmailConfirmBanner } from "./EmailConfirmBanner";
import { MessagePreferences } from "./MessagePreferences";
import { useMyStaffInvites, useRemoveAvatar, useUpdateProfile } from "./hooks";
import { setThemePreference, useThemePreference, type ThemePreference } from "@/lib/theme/theme";
import { promptInstall, useInstallState } from "@/lib/pwa/install";
import { haptic } from "@/lib/pwa/environment";

// mirrors AccountController.updateProfile()
const profileSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name").max(60),
  lastName: z.string().trim().min(1, "Enter your last name").max(60),
  email: z.union([z.literal(""), z.email("Enter a valid email address").max(254)]),
  communityDisplayName: z.string().trim().max(40, "Keep it under 40 characters"),
});
type ProfileInput = z.infer<typeof profileSchema>;

const FIELDS = ["firstName", "lastName", "email", "communityDisplayName"] as const;

function ProfileForm({ me }: { me: MeDto }) {
  const update = useUpdateProfile();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<ProfileInput>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      firstName: me.firstName,
      lastName: me.lastName,
      email: me.email ?? "",
      communityDisplayName: me.communityDisplayName ?? "",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await update.mutateAsync({
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email || null,
        communityDisplayName: values.communityDisplayName || null,
      });
    } catch (error) {
      if (!applyApiErrors(error, setError, FIELDS)) setFormError(errorMessage(error));
    }
  });

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <FormAlert>{formError}</FormAlert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="First name" error={errors.firstName?.message}>
          {(control) => <Input {...control} autoComplete="given-name" {...register("firstName")} />}
        </FormField>
        <FormField label="Last name" error={errors.lastName?.message}>
          {(control) => <Input {...control} autoComplete="family-name" {...register("lastName")} />}
        </FormField>
      </div>
      <FormField
        label="Email"
        hint="(optional)"
        help="For receipts and account notices."
        error={errors.email?.message}
      >
        {(control) => (
          <Input {...control} type="email" autoComplete="email" {...register("email")} />
        )}
      </FormField>
      <FormField
        label="Community display name"
        hint="(optional)"
        help="Shown on community requests when you choose to show your name."
        error={errors.communityDisplayName?.message}
      >
        {(control) => <Input {...control} maxLength={40} {...register("communityDisplayName")} />}
      </FormField>
      <NetworkButton
        type="submit"
        className="w-fit"
        disabled={!isDirty}
        loading={update.isPending}
        loadingLabel="Saving…"
      >
        Save profile
      </NetworkButton>
    </form>
  );
}

function NavRow({
  href,
  icon,
  label,
  detail,
}: {
  href: Route;
  icon: React.ReactNode;
  label: string;
  detail?: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-14 items-center gap-3 rounded-lg px-3 py-2 hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
      >
        <span className="text-navy">{icon}</span>
        <span className="flex flex-1 flex-col">
          <span className="text-[15px] font-semibold text-ink">{label}</span>
          {detail ? (
            <span className="text-[13px] leading-[18px] text-ink-muted">{detail}</span>
          ) : null}
        </span>
        <ChevronRight size={20} strokeWidth={1.75} aria-hidden className="text-ink-muted" />
      </Link>
    </li>
  );
}

const icon = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;

const themeChoices: {
  value: ThemePreference;
  label: string;
  description: string;
  Icon: typeof Sun;
}[] = [
  { value: "system", label: "System", description: "Follow your device setting", Icon: Monitor },
  { value: "light", label: "Light", description: "Use the light appearance", Icon: Sun },
  { value: "dark", label: "Dark", description: "Use the dark appearance", Icon: Moon },
];

function AppearanceSettings() {
  const preference = useThemePreference();
  const [storageWarning, setStorageWarning] = useState(false);

  return (
    <Card className="flex flex-col gap-4 p-4 md:p-5">
      <div>
        <h2 className="text-[18px] leading-6 font-bold text-navy">Appearance</h2>
        <p className="mt-1 text-[14px] leading-5 text-ink-muted">
          Choose how ChooLink looks on this device.
        </p>
      </div>
      <div role="group" aria-label="Theme preference" className="grid gap-2 sm:grid-cols-3">
        {themeChoices.map(({ value, label, description, Icon }) => {
          const selected = preference === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={selected}
              onClick={() => setStorageWarning(!setThemePreference(value))}
              className={`flex min-h-[76px] items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none ${
                selected
                  ? "border-navy bg-navy-50 text-navy"
                  : "border-line bg-surface text-ink hover:bg-navy-50"
              }`}
            >
              <Icon size={20} strokeWidth={1.75} aria-hidden className="shrink-0" />
              <span className="flex min-w-0 flex-col">
                <span className="text-[15px] leading-5 font-semibold">{label}</span>
                <span className="text-[12px] leading-4 text-ink-muted">{description}</span>
              </span>
            </button>
          );
        })}
      </div>
      {storageWarning ? (
        <FormAlert tone="info">
          Your choice is active, but this browser did not allow it to be saved for your next visit.
        </FormAlert>
      ) : null}
    </Card>
  );
}

function InstallAppCard() {
  const install = useInstallState();
  if (install.isStandalone || (!install.canNativeInstall && !install.isIosSafari)) return null;

  return (
    <Card className="flex items-start gap-3 border-gold/30 bg-gradient-to-br from-surface via-surface to-gold-100/35 p-4 md:p-5">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-navy text-gold">
        {install.canNativeInstall ? (
          <Download size={20} strokeWidth={1.85} aria-hidden />
        ) : (
          <Share size={20} strokeWidth={1.85} aria-hidden />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 className="text-[16px] leading-5 font-bold text-navy">Install ChooLink app</h2>
        {install.canNativeInstall ? (
          <>
            <p className="text-[13px] leading-[18px] text-ink-muted">
              Add ChooLink to your home screen for instant launch and native order notifications.
            </p>
            <Button
              size="sm"
              className="mt-1.5 w-fit"
              onClick={() => {
                haptic("light");
                void promptInstall();
              }}
            >
              Install app
            </Button>
          </>
        ) : (
          <p className="text-[13px] leading-[18px] text-ink-muted">
            In Safari, tap <span className="font-semibold text-navy">Share</span> then{" "}
            <span className="font-semibold text-navy">Add to Home Screen</span> to use ChooLink
            like a native app.
          </p>
        )}
      </div>
    </Card>
  );
}

export function AccountView() {
  const queryClient = useQueryClient();
  const me = useMe();
  const logout = useLogout();
  const removeAvatar = useRemoveAvatar();
  const invites = useMyStaffInvites(Boolean(me.data));
  const inviteCount = invites.data?.length ?? 0;

  if (me.isPending) {
    return (
      <div aria-busy="true" className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }
  if (me.isError) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  if (!me.data) return null;
  const user = me.data;
  const avatar = user.avatarUrl
    ? [{ id: "avatar", url: user.avatarUrl, cardUrl: user.avatarUrl, sortOrder: 0 }]
    : [];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
        Account
      </h1>

      <EmailConfirmBanner me={user} />

      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Profile</h2>
        {user.avatarIsStoreLogo ? (
          <p className="text-[15px] leading-[22px] text-ink-muted">
            Your store logo is your profile picture.{" "}
            <Link
              href={"/vendor/storefront" as Route}
              className="font-semibold text-navy underline decoration-gold underline-offset-2 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
            >
              Change it in storefront settings
            </Link>
            .
          </p>
        ) : (
          <ImageUploader
            label="Profile photo"
            images={avatar}
            max={1}
            uploadPath="account/avatar"
            onUploaded={(data) => {
              queryClient.setQueryData(authKeys.me(), data as MeDto);
            }}
            onRemove={() => removeAvatar.mutate()}
          />
        )}
        <ProfileForm me={user} />
      </Card>

      <AppearanceSettings />

      <InstallAppCard />

      <Card className="p-2">
        <ul className="flex flex-col">
          <NavRow href={"/orders" as Route} icon={<Package {...icon} />} label="Orders" />
          <NavRow
            href={"/account/addresses" as Route}
            icon={<MapPin {...icon} />}
            label="Delivery addresses"
          />
          <NavRow
            href={"/account/phone" as Route}
            icon={<Phone {...icon} />}
            label="Phone number"
            detail={user.phone ? formatPhone(user.phone) : "Not set"}
          />
          <NavRow
            href={"/account/security" as Route}
            icon={<KeyRound {...icon} />}
            label="Password and devices"
          />
          <NavRow
            href={"/account/invitations" as Route}
            icon={<MailOpen {...icon} />}
            label="Staff invitations"
            detail={
              inviteCount > 0
                ? `${inviteCount} waiting for your answer`
                : "Invitations from stores to join as staff"
            }
          />
          <NavRow
            href={"/account/notifications" as Route}
            icon={<Bell {...icon} />}
            label="Notifications"
          />
          {user.vendors.length > 0 ? (
            <NavRow href={"/vendor" as Route} icon={<Store {...icon} />} label="Vendor workspace" />
          ) : (
            <NavRow href={"/sell" as Route} icon={<Store {...icon} />} label="Sell on ChooLink" />
          )}
          {user.isAdmin ? (
            <NavRow
              href={"/admin" as Route}
              icon={<ShieldCheck {...icon} />}
              label="Admin console"
            />
          ) : null}
        </ul>
      </Card>

      <Button variant="outline" onClick={() => logout.mutate(undefined)} loading={logout.isPending}>
        <LogOut size={18} strokeWidth={1.75} aria-hidden />
        Sign out
      </Button>
    </div>
  );
}
