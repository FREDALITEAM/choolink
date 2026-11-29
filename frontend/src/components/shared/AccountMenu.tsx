"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { LogOut, Package, ShieldCheck, Store, User } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { DropdownMenu, type MenuItem } from "@/components/ui/DropdownMenu";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLogout, useMe } from "@/features/auth/hooks";
import { formatPhone } from "@/lib/format/phone";

const icon = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;

/** The signed-in person's menu, or Sign in / Create account for a visitor. */
export function AccountMenu() {
  const router = useRouter();
  const me = useMe();
  const logout = useLogout();

  if (me.isPending) return <Skeleton className="size-11 rounded-full" />;
  const user = me.data;

  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
          <Link href="/login">Sign in</Link>
        </Button>
        <Button asChild size="sm">
          <Link href="/register">Create account</Link>
        </Button>
      </div>
    );
  }

  const fullName = `${user.firstName} ${user.lastName}`;
  const items: MenuItem[] = [
    {
      type: "label",
      label: fullName,
      description: user.phone ? formatPhone(user.phone) : (user.email ?? undefined),
    },
    { type: "separator" },
    { label: "Account", icon: <User {...icon} />, href: "/account" as Route },
    { label: "Orders", icon: <Package {...icon} />, href: "/orders" as Route },
  ];
  if (user.vendors.length > 0) {
    items.push({ label: "Vendor workspace", icon: <Store {...icon} />, href: "/vendor" as Route });
  } else {
    items.push({ label: "Sell on ChooLink", icon: <Store {...icon} />, href: "/sell" as Route });
  }
  if (user.isAdmin) {
    items.push({
      label: "Admin console",
      icon: <ShieldCheck {...icon} />,
      href: "/admin" as Route,
    });
  }
  items.push(
    { type: "separator" },
    {
      label: "Sign out",
      icon: <LogOut {...icon} />,
      onSelect: () => logout.mutate(undefined, { onSuccess: () => router.replace("/") }),
    },
  );

  return (
    <DropdownMenu
      trigger={
        <button
          type="button"
          className="rounded-full focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <Avatar name={fullName} src={user.avatarUrl} className="size-11" />
          <span className="sr-only">account menu</span>
        </button>
      }
      items={items}
    />
  );
}
