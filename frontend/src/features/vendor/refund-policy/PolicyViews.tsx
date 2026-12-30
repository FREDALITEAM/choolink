"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { SafeMarkdown } from "@/components/ui/SafeMarkdown";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { api } from "@/lib/api/client";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { useVendor } from "@/features/vendor/VendorContext";
import { useMyVendor, vendorKeys } from "@/features/vendor/hooks";
import { vendorRefundPolicyKey, useVendorRefundPolicy } from "./policy";

function PolicyDocument({ policy }: { policy: NonNullable<ReturnType<typeof useVendorRefundPolicy>["data"]> }) {
  return (
    <Card className="flex flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-col gap-2">
        <p className="text-[12px] font-bold tracking-[0.12em] text-gold-600 uppercase">
          Version {policy.version} · Published {formatDate(policy.publishedAt)}
        </p>
        <h1 className="text-[26px] leading-8 font-extrabold text-navy">{policy.title}</h1>
        <p className="text-[15px] leading-6 text-ink-muted">{policy.summary}</p>
      </div>
      <div className="max-h-[65dvh] overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface p-4 sm:p-6">
        <SafeMarkdown source={policy.body} />
      </div>
    </Card>
  );
}

export function PublicVendorRefundPolicy({ version }: { version?: string }) {
  const query = useVendorRefundPolicy(version);
  if (query.isPending) return <Skeleton className="h-[32rem] rounded-2xl" />;
  if (query.isError)
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 py-4">
      <PolicyDocument policy={query.data} />
      {version ? (
        <Link
          href={"/vendor-refund-policy" as Route}
          className="w-fit font-semibold text-navy underline"
        >
          View current policy
        </Link>
      ) : null}
    </div>
  );
}

export function VendorRefundPolicyAcceptance() {
  const { active } = useVendor();
  const queryClient = useQueryClient();
  const vendor = useMyVendor(active.id);
  const policy = useVendorRefundPolicy();
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forceAccept, setForceAccept] = useState(false);
  const needsAcceptance = vendor.data?.refundPolicy?.needsAcceptance ?? false;
  const accept = useMutation({
    mutationFn: async () => {
      if (!policy.data) throw new Error("The current refund policy is not available.");
      return api.post("vendor/refund-policy/accept", {
        body: { acceptRefundPolicy: true, refundPolicyVersion: policy.data.version },
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: vendorKeys.mine(active.id) });
      await queryClient.invalidateQueries({ queryKey: vendorRefundPolicyKey });
    },
  });

  if (vendor.isPending || policy.isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (vendor.isError)
    return <ErrorState error={vendor.error} onRetry={() => void vendor.refetch()} />;
  if (policy.isError)
    return <ErrorState error={policy.error} onRetry={() => void policy.refetch()} />;

  async function submit() {
    setError(null);
    try {
      await accept.mutateAsync();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 409) {
        if (reason.key === "policy_version_outdated") {
          setAccepted(false);
          setError("The policy was updated, please read it again.");
          await policy.refetch();
          return;
        }
        if (reason.key === "refund_policy_not_accepted") setForceAccept(true);
      }
      setError(errorMessage(reason));
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div>
        <p className="text-[12px] font-bold tracking-[0.12em] text-gold-600 uppercase">
          Vendor settings
        </p>
        <h1 className="text-[28px] leading-9 font-extrabold text-navy">Refund policy</h1>
      </div>
      {active.role !== "OWNER" ? (
        <FormAlert tone="info">Ask the store owner to accept the updated refund policy.</FormAlert>
      ) : null}
      {!needsAcceptance && !forceAccept ? (
        <FormAlert tone="success">
          Your store has accepted version {vendor.data.refundPolicy.acceptedVersion ?? "—"}
          {vendor.data.refundPolicy.acceptedAt
            ? ` on ${formatDateTime(vendor.data.refundPolicy.acceptedAt)}`
            : ""}
          .
        </FormAlert>
      ) : null}
      <PolicyDocument policy={policy.data} />
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      {active.role === "OWNER" && (needsAcceptance || forceAccept) ? (
        <Card className="flex flex-col gap-4 p-4">
          <label className="flex items-start gap-3 text-[15px] leading-[22px] text-ink">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
              className="mt-1 size-4 accent-navy"
            />
            <span>
              I have read and accept the ChooLink Vendor Refund Policy (version {policy.data.version}).
            </span>
          </label>
          <Button
            className="w-fit"
            disabled={!accepted || accept.isPending}
            loading={accept.isPending}
            loadingLabel="Accepting…"
            onClick={() => void submit()}
          >
            Accept policy
          </Button>
        </Card>
      ) : null}
    </div>
  );
}

export function VendorRefundPolicySettings() {
  const { active } = useVendor();
  const vendor = useMyVendor(active.id);
  if (vendor.isPending) return <Skeleton className="h-32 rounded-xl" />;
  if (vendor.isError)
    return <ErrorState error={vendor.error} onRetry={() => void vendor.refetch()} />;
  const acceptedVersion = vendor.data.refundPolicyAcceptedVersion;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-[26px] font-extrabold text-navy">Refund policy</h1>
      <Card className="flex flex-col gap-3 p-4 md:p-5">
        <p className="text-[15px] leading-[22px] text-ink">
          {acceptedVersion
            ? `You accepted version ${acceptedVersion}${vendor.data.refundPolicyAcceptedAt ? ` on ${formatDateTime(vendor.data.refundPolicyAcceptedAt)}` : ""}.`
            : "Your store has not accepted a refund policy yet."}
        </p>
        {acceptedVersion ? (
          <Link
            href={`/vendor-refund-policy/${acceptedVersion}` as Route}
            className="w-fit font-semibold text-navy underline"
          >
            Read accepted version {acceptedVersion}
          </Link>
        ) : null}
        <Link
          href={"/vendor/refund-policy" as Route}
          className="w-fit font-semibold text-navy underline"
        >
          View current policy and acceptance
        </Link>
      </Card>
    </div>
  );
}
