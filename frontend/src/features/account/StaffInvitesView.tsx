"use client";

import { Store } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatDate } from "@/lib/format/dates";
import { BackLink } from "./BackLink";
import { useAnswerStaffInvite, useMyStaffInvites } from "./hooks";

/** Stores that invited this person (by their phone number) to help run orders. Nobody becomes staff without accepting. */
export function StaffInvitesView() {
  const invites = useMyStaffInvites();
  const answer = useAnswerStaffInvite();

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <BackLink />
      <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
        Staff invitations
      </h1>
      {invites.isPending ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : invites.isError ? (
        <ErrorState
          error={invites.error}
          onRetry={() => void invites.refetch()}
          retrying={invites.isFetching}
        />
      ) : invites.data.length === 0 ? (
        <Card>
          <EmptyState
            title="No invitations"
            description="When a store invites your phone number to join as staff, it shows up here."
          />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {invites.data.map((invite) => {
            const busy = answer.isPending && answer.variables?.id === invite.id;
            return (
              <li key={invite.id}>
                <Card className="flex flex-col gap-3 p-4 md:p-5">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-navy-50 text-navy">
                      <Store size={20} strokeWidth={1.75} aria-hidden />
                    </span>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <h2 className="text-[17px] leading-6 font-bold text-navy">
                        {invite.vendorName}
                      </h2>
                      <p className="text-[14px] text-ink-muted">
                        {invite.invitedBy ? `${invite.invitedBy} invited you` : "You were invited"}{" "}
                        on {formatDate(invite.invitedAt)} · expires {formatDate(invite.expiresAt)}
                      </p>
                    </div>
                  </div>
                  <p className="text-[15px] leading-[22px] text-ink">
                    As staff you can see and handle this store&apos;s orders and menu. You can&apos;t
                    see its payouts. Your customer account stays as it is.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => answer.mutate({ id: invite.id, accept: true })}
                      loading={busy && answer.variables?.accept === true}
                      loadingLabel="Joining…"
                      disabled={busy}
                    >
                      Accept
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => answer.mutate({ id: invite.id, accept: false })}
                      loading={busy && answer.variables?.accept === false}
                      loadingLabel="Declining…"
                      disabled={busy}
                    >
                      Decline
                    </Button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
