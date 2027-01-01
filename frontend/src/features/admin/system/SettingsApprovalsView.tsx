"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { ProtectedSettingChangeDto, ProtectedSettingChangesDto } from "@/lib/api/types/finance";
import { formatDateTime } from "@/lib/format/dates";
import { useQueryClient } from "@tanstack/react-query";
import { adminKeys, useAdminGet } from "../data";
import { ActionDialog, AdminPage } from "../ui";

const STATUS_TONE: Record<ProtectedSettingChangeDto["status"], "warning" | "success" | "danger" | "neutral"> = {
  PENDING: "warning",
  APPLIED: "success",
  REJECTED: "danger",
  CANCELLED: "neutral",
  EXPIRED: "neutral",
};

function shownValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "empty";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

export function SettingsApprovalsView() {
  const query = useAdminGet<ProtectedSettingChangesDto | ProtectedSettingChangeDto[]>("admin/settings/changes");
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState<ProtectedSettingChangeDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const changes = Array.isArray(query.data) ? query.data : query.data?.items ?? [];

  async function decide(change: ProtectedSettingChangeDto, action: "approve" | "reject" | "cancel", note?: string | null) {
    setError(null);
    setPendingId(change.id);
    try {
      await api.post(`admin/settings/changes/${encodeURIComponent(change.id)}/${action}`, action === "reject" ? { body: { note } } : {});
      await queryClient.invalidateQueries({ queryKey: adminKeys.all });
      await query.refetch();
    } catch (reason) {
      if (typeof reason === "object" && reason !== null && "status" in reason && reason.status === 409) {
        setError("This setting request was already decided or has expired. The latest requests have been refreshed.");
        await query.refetch();
      } else {
        setError(errorMessage(reason));
        throw reason;
      }
    } finally {
      setPendingId(null);
    }
  }

  return (
    <AdminPage title="Settings approvals" description="Protected money settings need independent approval before they take effect.">
      {error ? <FormAlert>{error}</FormAlert> : null}
      {query.isPending ? <div className="flex flex-col gap-3" aria-busy="true"><Skeleton className="h-36 rounded-xl" /><Skeleton className="h-36 rounded-xl" /></div> :
        query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /> :
          changes.length === 0 ? <EmptyState title="No setting changes to review" description="Protected setting requests will appear here." /> : (
            <ul className="flex flex-col gap-3">
              {changes.map((change) => (
                <li key={change.id}>
                  <Card className={`flex flex-col gap-4 p-4 sm:p-5 ${change.status === "PENDING" ? "border-warning/30" : ""}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-[15px] font-bold text-navy">{change.setting}</p>
                        <p className="mt-1 break-words text-[13px] text-ink">
                          <span className="font-semibold">{shownValue(change.oldValue)}</span>
                          <span className="px-2 text-ink-muted">→</span>
                          <span className="font-semibold">{shownValue(change.newValue)}</span>
                        </p>
                      </div>
                      <Badge tone={STATUS_TONE[change.status]}>{change.status === "PENDING" ? "Waiting" : change.status.toLowerCase()}</Badge>
                    </div>
                    <dl className="grid gap-x-4 gap-y-2 border-t border-line pt-3 text-[12px] sm:grid-cols-3">
                      <div><dt className="font-semibold text-ink-muted">Requested by</dt><dd className="mt-0.5 text-ink">{change.askedBy}</dd></div>
                      <div><dt className="font-semibold text-ink-muted">Requested</dt><dd className="mt-0.5 text-ink">{formatDateTime(change.askedAt)}</dd></div>
                      <div><dt className="font-semibold text-ink-muted">{change.status === "PENDING" ? "Expires" : "Status"}</dt><dd className="mt-0.5 text-ink">{change.status === "PENDING" ? formatDateTime(change.expiresAt) : change.status}</dd></div>
                    </dl>
                    {change.note ? <p className="rounded-lg bg-navy-50 p-3 text-[13px] text-ink">{change.note}</p> : null}
                    {change.status === "PENDING" && (change.canApprove || change.canCancel) ? (
                      <div className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row">
                        {change.canApprove ? (
                          <>
                            <Button disabled={pendingId === change.id} loading={pendingId === change.id} onClick={() => void decide(change, "approve")}>Approve and apply</Button>
                            <Button variant="danger" disabled={pendingId === change.id} onClick={() => setRejecting(change)}>Reject</Button>
                          </>
                        ) : null}
                        {change.canCancel ? <Button variant="outline" disabled={pendingId === change.id} onClick={() => void decide(change, "cancel")}>Cancel my request</Button> : null}
                      </div>
                    ) : null}
                  </Card>
                </li>
              ))}
            </ul>
          )}
      <ActionDialog
        open={rejecting !== null}
        onOpenChange={(open) => { if (!open) setRejecting(null); }}
        title="Reject this setting change?"
        description="The person who requested it will be told why it was rejected."
        confirmLabel="Reject request"
        destructive
        note={{ label: "Reason", min: 3, max: 300 }}
        onConfirm={(note) => rejecting ? decide(rejecting, "reject", note) : Promise.resolve()}
      />
    </AdminPage>
  );
}
