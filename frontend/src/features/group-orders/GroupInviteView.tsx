"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { Bike, Clock3, Store, UsersRound } from "lucide-react";
import { useMe } from "@/features/auth/hooks";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { errorMessage } from "@/lib/api/errors";
import { formatDateTime } from "@/lib/format/dates";
import { useGroupOrderPreview, useJoinGroupOrder } from "./hooks";

export function GroupInviteView({ code }: { code: string }) {
  const router = useRouter();
  const me = useMe();
  const preview = useGroupOrderPreview(code);
  const join = useJoinGroupOrder();

  if (preview.isPending) {
    return <Skeleton className="mx-auto h-80 w-full max-w-xl rounded-2xl" />;
  }
  if (preview.isError) {
    return (
      <ErrorState
        error={preview.error}
        onRetry={() => void preview.refetch()}
      />
    );
  }
  const group = preview.data;

  async function joinGroup() {
    if (!me.data) {
      router.push(`/login?next=${encodeURIComponent(`/g/${code}`)}`);
      return;
    }
    try {
      const joined = await join.mutateAsync(code);
      router.push(`/groups/${joined.id}`);
    } catch {
      // Mutation error is rendered below so the server's 4xx message remains visible.
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-5 py-3">
      <Card className="overflow-hidden p-0 shadow-raised">
        <div className="relative flex min-h-32 items-center gap-4 bg-gradient-to-br from-navy via-navy-700 to-navy-900 p-5 text-white sm:p-7">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-10 -bottom-16 size-48 rounded-full bg-gold/20 blur-3xl"
          />
          {group.vendor.logoUrl ? (
            <Image
              src={group.vendor.logoUrl}
              alt=""
              width={64}
              height={64}
              unoptimized
              className="relative size-16 rounded-2xl border border-white/30 bg-white object-cover"
            />
          ) : (
            <span className="relative grid size-16 place-items-center rounded-2xl bg-white/10">
              <Store size={28} aria-hidden />
            </span>
          )}
          <div className="relative min-w-0">
            <p className="text-[12px] font-bold tracking-[0.12em] text-gold-200 uppercase">
              You&apos;re invited
            </p>
            <h1 className="mt-1 text-[24px] leading-8 font-extrabold">{group.title}</h1>
            <p className="mt-1 text-[14px] text-white/80">{group.vendor.name}</p>
          </div>
        </div>
        <div className="flex flex-col gap-5 p-5 sm:p-7">
          <p className="text-[15px] leading-6 text-ink">
            <span className="font-semibold text-navy">{group.hostName}</span> started this group.
            Join to add your own meals; the host will place one order for everyone.
          </p>
          <div className="grid gap-3 rounded-xl border border-line bg-navy-50/60 p-4 text-[14px] sm:grid-cols-2">
            <p className="flex items-center gap-2 text-ink">
              {group.fulfilment === "PICKUP" ? (
                <Store size={17} className="text-navy" aria-hidden />
              ) : (
                <Bike size={17} className="text-navy" aria-hidden />
              )}
              {group.fulfilment === "PICKUP" ? "Pickup" : "Delivery"}
              {group.deliveryZone ? ` · ${group.deliveryZone.name}` : ""}
            </p>
            <p className="flex items-center gap-2 text-ink">
              <UsersRound size={17} className="text-navy" aria-hidden />
              {group.people} of {group.maxPeople} people
            </p>
            <p className="flex items-center gap-2 text-ink sm:col-span-2">
              <Clock3 size={17} className="text-navy" aria-hidden />
              Closes {formatDateTime(group.closesAt)}
            </p>
          </div>
          {!group.canJoin && group.reason ? (
            <div className="flex flex-col gap-2">
              <Badge tone={group.status === "OPEN" ? "warning" : "neutral"}>{group.status}</Badge>
              <p role="status" className="rounded-lg border border-warning/30 bg-warning-50 p-3 text-[14px] text-ink">
                {group.reason}
              </p>
            </div>
          ) : null}
          {join.isError ? (
            <p role="alert" className="rounded-lg border border-danger/30 bg-danger-50 p-3 text-[14px] text-danger">
              {errorMessage(join.error)}
            </p>
          ) : null}
          <Button
            className="min-h-12 w-full"
            onClick={() => void joinGroup()}
            disabled={!group.canJoin || join.isPending || me.isPending}
          >
            {join.isPending ? "Joining…" : me.data ? "Join this group" : "Sign in to join"}
          </Button>
        </div>
      </Card>
    </main>
  );
}
