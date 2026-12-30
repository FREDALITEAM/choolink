"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { Heart, Home, LogOut, MailOpen, Package, ShieldCheck, Store, User, UsersRound } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { DropdownMenu, type MenuItem } from "@/components/ui/DropdownMenu";
import { Skeleton } from "@/components/ui/Skeleton";
import { useMyStaffInvites } from "@/features/account/hooks";
import { useLogout, useMe } from "@/features/auth/hooks";
import { formatPhone } from "@/lib/format/phone";
import { useSetting } from "@/lib/config/ConfigProvider";
import { cn } from "@/lib/utils";

const icon = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;

/** The signed-in person's menu, or Sign in / Create account for a visitor. */
export function AccountMenu({ hideTriggerOnMobile = false }: { hideTriggerOnMobile?: boolean } = {}) {
  const pathname = usePathname();
  const me = useMe();
  const logout = useLogout();
  const invites = useMyStaffInvites(Boolean(me.data));
  const favouritesEnabled = useSetting("favourites.enabled", false);

  if (me.isPending) {
    return (
      <Skeleton
        className={cn("size-11 rounded-full", hideTriggerOnMobile && "hidden md:block")}
      />
    );
  }
  const user = me.data;

  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
          <Link href="/login">Sign in</Link>
        </Button>
        <Button asChild size="sm">
          <Link href="/register" aria-label="Create account">
            Let&apos;s chop
          </Link>
        </Button>
      </div>
    );
  }

  const fullName = `${user.firstName} ${user.lastName}`;
  const inVendorWorkspace = pathname === "/vendor" || pathname.startsWith("/vendor/");
  const inAdminDashboard = pathname === "/admin" || pathname.startsWith("/admin/");
  const items: MenuItem[] = [
    {
      type: "label",
      label: fullName,
      description: user.phone ? formatPhone(user.phone) : (user.email ?? undefined),
      leading: <Avatar name={fullName} src={user.avatarUrl} size="md" />,
    },
    { type: "separator" },
    { label: "Account", icon: <User {...icon} />, href: "/account" as Route },
    { label: "Orders I placed", icon: <Package {...icon} />, href: "/orders" as Route },
    { label: "My groups", icon: <UsersRound {...icon} />, href: "/groups" as Route },
  ];
  if (favouritesEnabled) {
    items.splice(3, 0, { label: "Saved", icon: <Heart {...icon} />, href: "/saved" as Route });
  }
  const inviteCount = invites.data?.length ?? 0;
  if (inviteCount > 0) {
    items.push({
      label: "Staff invitations",
      icon: <MailOpen {...icon} />,
      href: "/account/invitations" as Route,
      badge: inviteCount,
    });
  }
  if (user.vendors.length > 0) {
    items.push(
      inVendorWorkspace
        ? { label: "Customer space", icon: <Store {...icon} />, href: "/" as Route }
        : { label: "Vendor workspace", icon: <Store {...icon} />, href: "/vendor" as Route },
    );
  } else {
    items.push({ label: "Sell on ChooLink", icon: <Store {...icon} />, href: "/sell" as Route });
  }
  if (user.isAdmin) {
    items.push({
      label: inAdminDashboard ? "Customer space" : "Admin console",
      icon: inAdminDashboard ? <Home {...icon} /> : <ShieldCheck {...icon} />,
      href: (inAdminDashboard ? "/" : "/admin") as Route,
    });
  }
  items.push(
    { type: "separator" },
    {
      label: "Sign out",
      icon: <LogOut {...icon} />,
      onSelect: () => logout.mutate(undefined),
    },
  );

  return (
    <DropdownMenu
      trigger={
        <button
          type="button"
          aria-label={`Open account menu for ${fullName}`}
          className={cn(
            "group inline-flex items-center gap-1 rounded-full p-0.5 transition-colors hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:outline-none",
            hideTriggerOnMobile && "hidden md:inline-flex",
          )}
        >
          <Avatar
            name={fullName}
            src={user.avatarUrl}
            className="size-10 ring-2 ring-surface transition-shadow group-hover:ring-navy-100 md:size-11"
          />
        </button>
      }
      items={items}
    />
  );
}
