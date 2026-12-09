"use client";

import Link from "next/link";
import type { Route } from "next";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { FormAlert } from "@/components/ui/FormAlert";
import { useMarkRead, useNotifications, useUnreadCount } from "./hooks";
import { NotificationItems } from "./NotificationList";
import { PushPrompt } from "./PushPrompt";

type Props = {
  /** Where "Settings" goes: the account's notification settings, or the workspace's order alerts. */
  settingsHref?: Route;
  emptyDescription?: string;
  /** Only this vendor workspace's notifications (the vendor portal). */
  vendorId?: string;
};

export function NotificationsView({
  settingsHref = "/account/notifications" as Route,
  emptyDescription = "Order updates, payments for your Pay for Me links and thank-yous appear here.",
  vendorId,
}: Props) {
  const query = useNotifications(true, vendorId);
  const accountUnread = useUnreadCount(!vendorId).data ?? 0;
  const { markRead, isPending } = useMarkRead();
  const items = query.data?.pages.flatMap((p) => p.data) ?? [];
  // in a workspace "all" means this workspace's, not the person's customer notifications too
  const unreadIds = items.filter((n) => !n.read).map((n) => n.id);
  const unread = vendorId ? unreadIds.length : accountUnread;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
          Notifications
        </h1>
        <div className="flex gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href={settingsHref}>Settings</Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={unread === 0 || isPending}
            onClick={() => markRead(vendorId ? unreadIds : "all")}
          >
            Mark all as read
          </Button>
        </div>
      </div>
      <PushPrompt where="account" />
      {query.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-18 rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 && query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : items.length === 0 ? (
        <EmptyState title="No notifications yet" description={emptyDescription} />
      ) : (
        <>
          {query.isError ? (
            <FormAlert tone="info">
              {query.failureCount >= 2 ? "Reconnecting… " : "Could not refresh notifications. "}
              Your saved notifications are still shown.{" "}
              <button
                type="button"
                className="font-semibold underline"
                onClick={() => void query.refetch()}
              >
                Try again
              </button>
            </FormAlert>
          ) : query.isFetching && query.failureCount >= 2 ? (
            <p role="status" className="text-[12px] text-ink-muted">
              Reconnecting…
            </p>
          ) : null}
          <NotificationItems items={items} />
          {query.hasNextPage ? (
            <Button
              variant="outline"
              className="self-center"
              loading={query.isFetchingNextPage}
              loadingLabel="Loading…"
              onClick={() => void query.fetchNextPage()}
            >
              Load more
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
