"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Bike, Clock3, Store, UsersRound } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { useMe } from "@/features/auth/hooks";
import { formatDateTime } from "@/lib/format/dates";
import { GroupPaymentState } from "./GroupPaymentState";
import { useGroupOrders } from "./hooks";

export function GroupsView() {
  const me = useMe();
  const [open, setOpen] = useState(true);
  const [page, setPage] = useState(1);
  const groups = useGroupOrders(open, page, Boolean(me.data));

  if (me.isPending) return <Skeleton className="mx-auto h-64 w-full max-w-3xl rounded-xl" />;
  if (!me.data) {
    return (
      <EmptyState
        title="Sign in to see your groups"
        description="Group orders you join or start will appear here."
        action={<Button asChild><Link href={`/login?next=${encodeURIComponent("/groups")}`}>Sign in</Link></Button>}
      />
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-5 py-2 sm:gap-6 sm:py-4">
      <header className="relative isolate overflow-hidden rounded-2xl border border-navy/10 bg-gradient-to-br from-navy via-navy-800 to-navy-950 px-5 py-6 text-white shadow-card sm:px-7 sm:py-7">
        <div aria-hidden className="pointer-events-none absolute -top-16 -right-10 -z-10 size-52 rounded-full bg-gold/25 blur-3xl" />
        <div className="flex items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/10 text-gold sm:size-14">
            <UsersRound size={25} strokeWidth={1.8} aria-hidden />
          </span>
          <div>
            <p className="text-[11px] font-bold tracking-[0.14em] text-gold-200 uppercase">Your orders together</p>
            <h1 className="mt-0.5 text-[26px] leading-8 font-extrabold sm:text-[29px]">My groups</h1>
            <p className="mt-1 text-[13px] leading-5 text-white/75 sm:text-[14px]">Follow the meals and status for group orders you&apos;ve joined.</p>
          </div>
        </div>
      </header>
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-navy-50 p-1">
        {[
          { value: true, label: "Open groups", countLabel: "Join in" },
          { value: false, label: "Past groups", countLabel: "History" },
        ].map((tab) => (
          <button
            key={tab.label}
            type="button"
            aria-pressed={open === tab.value}
            onClick={() => { setOpen(tab.value); setPage(1); }}
            className={`min-h-12 rounded-lg px-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none ${open === tab.value ? "bg-white text-navy shadow-sm" : "text-ink-muted hover:bg-white/60 hover:text-navy"}`}
          >
            <span className="flex items-center justify-between gap-2 px-1">
              <span className="text-[14px] font-bold">{tab.label}</span>
              <span className={`text-[11px] font-semibold ${open === tab.value ? "text-gold-700" : "text-ink-muted"}`}>{tab.countLabel}</span>
            </span>
          </button>
        ))}
      </div>
      {groups.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-28 rounded-xl" /><Skeleton className="h-28 rounded-xl" />
        </div>
      ) : groups.isError ? (
        <ErrorState error={groups.error} onRetry={() => void groups.refetch()} />
      ) : groups.data.data.length === 0 ? (
        <EmptyState
          title={open ? "No open group orders" : "No past group orders"}
          description={open ? "Start a group from a vendor’s page or join one using an invite link." : "Placed, cancelled and expired groups will show here."}
          action={open ? <Button asChild variant="outline"><Link href="/explore">Explore stores</Link></Button> : undefined}
        />
      ) : (
        <>
          <div className="flex flex-col gap-3.5">
            {groups.data.data.map((group) => (
              <Card key={group.id} className="group relative isolate overflow-hidden border-line p-0 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-navy/20 hover:shadow-raised">
                <div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-gold via-gold-300 to-navy-100" aria-hidden />
                <div className="flex flex-col gap-4 p-4 pl-5 sm:flex-row sm:items-center sm:justify-between sm:p-5 sm:pl-6">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span className={`mt-0.5 grid size-11 shrink-0 place-items-center rounded-xl ${
                      group.status === "OPEN" ? "bg-success-50 text-success-700" : "bg-navy-50 text-navy"
                    }`}>
                      <UsersRound size={20} aria-hidden />
                    </span>
                    <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/groups/${group.id}`}
                        className="rounded-sm text-[16px] leading-6 font-bold text-navy hover:underline focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none sm:text-[17px]"
                      >
                        {group.title}
                      </Link>
                      {group.status !== "PLACED" || !group.order ? (
                        <Badge tone={group.status === "OPEN" ? "success" : "neutral"}>
                          {group.status === "OPEN" ? "Collecting meals" : group.status === "CANCELLED" ? "Cancelled" : group.status === "EXPIRED" ? "Closed" : "Order placed"}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[14px] font-medium text-ink">{group.vendor.name}</p>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[12px] text-ink-muted">
                      <span className="inline-flex items-center gap-1.5">{group.fulfilment === "PICKUP" ? <Store size={14} aria-hidden /> : <Bike size={14} aria-hidden />}{group.fulfilment === "PICKUP" ? "Pickup" : "Delivery"}</span>
                      <span className="inline-flex items-center gap-1.5"><UsersRound size={14} aria-hidden />{group.people} {group.people === 1 ? "person" : "people"}</span>
                      <span className="inline-flex items-center gap-1.5"><Clock3 size={14} aria-hidden />{group.status === "OPEN" ? `Closes ${formatDateTime(group.closesAt)}` : `Started ${formatDateTime(group.createdAt)}`}</span>
                    </div>
                    </div>
                  </div>
                  <Button asChild variant="outline" className="w-full shrink-0 sm:w-auto">
                    <Link href={`/groups/${group.id}`}>
                      Open group <ArrowRight size={16} aria-hidden />
                    </Link>
                  </Button>
                </div>
                {group.status === "PLACED" ? (
                  <GroupPaymentState
                    awaitingPayment={group.awaitingPayment}
                    isHost={group.isHost}
                    orderId={group.orderId}
                    order={group.order}
                    compact
                  />
                ) : null}
              </Card>
            ))}
          </div>
          {groups.data.meta ? (
            <Pagination meta={groups.data.meta} onPageChange={setPage} disabled={groups.isFetching} />
          ) : null}
        </>
      )}
    </main>
  );
}
