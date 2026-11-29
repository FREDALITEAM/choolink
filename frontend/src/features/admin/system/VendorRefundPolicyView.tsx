"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { SafeMarkdown } from "@/components/ui/SafeMarkdown";
import type {
  AdminVendorRefundPoliciesDto,
  AdminVendorRefundPolicyDto,
} from "@/lib/api/types/admin";
import { Permission, hasPermission } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format/dates";
import { useAdmin } from "../AdminContext";
import { useAdminGet, useAdminWrite } from "../data";
import { ActionDialog, AdminPage } from "../ui";
import { vendorRefundPolicyKey } from "@/features/vendor/refund-policy/policy";

export function VendorRefundPolicyView() {
  const me = useAdmin();
  const canPublish = hasPermission(me.permissions, Permission.SETTINGS_MANAGE);
  const policies = useAdminGet<AdminVendorRefundPoliciesDto>("admin/policies/vendor-refund");

  const versions = useMemo(
    () => [...(policies.data?.items ?? [])].sort((a, b) => b.version - a.version),
    [policies.data],
  );
  const current = versions[0];

  if (policies.isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (policies.isError)
    return (
      <ErrorState
        error={policies.error}
        onRetry={() => void policies.refetch()}
        retrying={policies.isFetching}
      />
    );

  return (
    <AdminPage
      title="Vendor refund policy"
      description="Published versions are immutable. Vendors must accept each new version."
    >
      <FormAlert tone="info">
        {policies.data.vendorsYetToAcceptCurrent} vendors have not accepted the current version.
      </FormAlert>
      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-bold text-navy">Published versions</h2>
        {versions.length === 0 ? (
          <Card className="p-4 text-[15px] text-ink-muted">No policy version has been published.</Card>
        ) : (
          <ul className="flex flex-col gap-3">
            {versions.map((policy) => (
              <li key={policy.id}>
                <Card className="flex flex-col gap-3 p-4 md:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-[17px] font-bold text-navy">
                        Version {policy.version} · {policy.title}
                      </h3>
                      <p className="mt-1 text-[13px] text-ink-muted">
                        Published {formatDateTime(policy.publishedAt)}
                        {policy.publishedByName ? ` by ${policy.publishedByName}` : ""}
                        {" · "}
                        {policy.acceptances} acceptances
                      </p>
                    </div>
                    {policy.version === current?.version ? (
                      <span className="rounded-full bg-success-50 px-3 py-1 text-[12px] font-bold text-success">
                        Current
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[14px] leading-5 text-ink-muted">{policy.summary}</p>
                  <details className="rounded-lg border border-line p-3">
                    <summary className="cursor-pointer font-semibold text-navy">
                      Preview version {policy.version}
                    </summary>
                    <div className="mt-3 border-t border-line pt-3">
                      <SafeMarkdown source={policy.body} />
                    </div>
                  </details>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canPublish ? <PolicyPublisher key={current?.version ?? 0} current={current} /> : null}
    </AdminPage>
  );
}

function PolicyPublisher({ current }: { current: AdminVendorRefundPolicyDto | undefined }) {
  const queryClient = useQueryClient();
  const write = useAdminWrite();
  const [title, setTitle] = useState(current?.title ?? "");
  const [summary, setSummary] = useState(current?.summary ?? "");
  const [body, setBody] = useState(current?.body ?? "");
  const [confirming, setConfirming] = useState(false);

  async function publish() {
    await write.mutateAsync({
      method: "post",
      path: "admin/policies/vendor-refund",
      body: { title: title.trim(), summary: summary.trim(), body: body.trim() },
      fallback: "New vendor refund policy published.",
    });
    await queryClient.invalidateQueries({ queryKey: vendorRefundPolicyKey });
    setConfirming(false);
  }

  return (
    <Card className="flex flex-col gap-4 p-4 md:p-5">
          <div>
            <h2 className="text-[18px] font-bold text-navy">Publish new version</h2>
            <p className="mt-1 text-[14px] leading-5 text-ink-muted">
              Start with the current policy and update its Markdown text.
            </p>
          </div>
          <FormField label="Title" required>
            {(control) => (
              <Input value={title} onChange={(event) => setTitle(event.target.value)} {...control} />
            )}
          </FormField>
          <FormField label="Summary" required>
            {(control) => (
              <Textarea
                rows={2}
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                {...control}
              />
            )}
          </FormField>
          <FormField label="Policy body (Markdown)" required>
            {(control) => (
              <Textarea
                rows={12}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                {...control}
                className="font-mono text-[14px]"
              />
            )}
          </FormField>
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4">
            <h3 className="font-bold text-navy">Live preview</h3>
            <SafeMarkdown source={body} />
          </div>
          <Button
            className="w-fit"
            disabled={!title.trim() || !summary.trim() || !body.trim()}
            onClick={() => setConfirming(true)}
          >
            Publish new version
          </Button>
          <ActionDialog
            open={confirming}
            onOpenChange={setConfirming}
            title="Publish this policy version?"
            description="Published versions cannot be edited or withdrawn. All vendors will be asked to read and accept this new version."
            confirmLabel="Publish policy"
            pendingLabel="Publishing…"
            onConfirm={publish}
          />
    </Card>
  );
}
