"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { AccessDenied } from "@/components/shared/AccessDenied";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Card } from "@/components/ui/Card";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import type { PrivateVendorDto } from "@/lib/api/types/vendor";
import { toast } from "@/lib/toast";
import { useVendor } from "../VendorContext";
import { formatDateTime } from "@/lib/format/dates";
import { useMyVendor, useSetPayout, useWithdrawPayoutChange } from "../hooks";
import {
  PayoutFields,
  emptyPayout,
  payoutSchema,
  toPayoutInput,
  useProviders,
  type PayoutValues,
} from "./PayoutFields";

const FIELDS = ["bankCode", "accountNumber", "accountName"] as const;

function Current({ vendor }: { vendor: PrivateVendorDto }) {
  const p = vendor.payout;
  return (
    <Card className="flex flex-col gap-3 p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Current payout account</h2>
        <StatusBadge kind="payout" status={p.status} />
      </div>
      {p.status === "NOT_SET" ? (
        <p className="text-[15px] text-ink-muted">
          No account yet. Add one below to receive payments.
        </p>
      ) : (
        <dl className="grid gap-2 text-[15px] sm:grid-cols-2">
          <div>
            <dt className="text-[13px] font-semibold text-ink-muted">
              {p.method === "MOBILE_MONEY" ? "Network" : "Bank"}
            </dt>
            <dd>{p.bankName ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-[13px] font-semibold text-ink-muted">Account</dt>
            <dd className="tabular-nums">{p.accountLast4 ? `•••• ${p.accountLast4}` : "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[13px] font-semibold text-ink-muted">Name</dt>
            <dd>{p.accountName ?? "—"}</dd>
          </div>
        </dl>
      )}
      {p.status === "FAILED" ? (
        <FormAlert>
          Paystack could not set up this account{p.error ? `: ${p.error}` : "."} Check the details
          and save them again.
        </FormAlert>
      ) : null}
      {p.status === "PENDING" ? (
        <FormAlert tone="info">
          {vendor.status === "VERIFIED"
            ? "Being set up with Paystack. This usually takes a moment; refresh to check."
            : "Saved. It is set up with Paystack once ChooLink approves your store."}
        </FormAlert>
      ) : null}
      {p.status === "ACTIVE" ? (
        <FormAlert tone="success">
          Active. Your share of each paid order is settled here, normally the next working day.
        </FormAlert>
      ) : null}
    </Card>
  );
}

/** A new account waits for ChooLink's check (the team calls the owner); until then nothing changes for payouts. */
function PendingChange({ vendor }: { vendor: PrivateVendorDto }) {
  const { active } = useVendor();
  const withdraw = useWithdrawPayoutChange(active.id);
  const pending = vendor.payout.pendingChange;
  if (!pending) return null;
  return (
    <Card className="flex flex-col gap-3 border-gold bg-gold-100 p-4 md:p-5" role="status">
      <h2 className="text-[18px] leading-6 font-bold text-navy">Change waiting for ChooLink</h2>
      <p className="text-[15px] leading-[22px] text-ink">
        New account ending {pending.accountLast4} is waiting for ChooLink&apos;s check. Payouts still go
        to your current account.
      </p>
      <p className="text-[13px] text-ink-muted">
        {pending.bankName} · {pending.accountName} · asked {formatDateTime(pending.requestedAt)}
      </p>
      <Button
        variant="outline"
        className="w-fit"
        loading={withdraw.isPending}
        loadingLabel="Withdrawing…"
        onClick={() => void withdraw.mutateAsync(undefined).catch((error) => toast.error(error))}
      >
        Withdraw change
      </Button>
    </Card>
  );
}

function UpdateForm({ vendor }: { vendor: PrivateVendorDto }) {
  const { active } = useVendor();
  const save = useSetPayout(active.id);
  const [formError, setFormError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const isChange = vendor.payout.status !== "NOT_SET";
  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PayoutValues, unknown, z.output<typeof payoutSchema>>({
    resolver: zodResolver(payoutSchema),
    defaultValues: { ...emptyPayout, method: vendor.payout.method ?? "MOBILE_MONEY" },
  });
  const values = useWatch({ control }) as PayoutValues;
  const { providers } = useProviders(values.method);

  async function onSubmit(data: z.output<typeof payoutSchema>) {
    setFormError(null);
    setPasswordError(null);
    if (!password) {
      setPasswordError("Enter your password to confirm it is you.");
      return;
    }
    try {
      const saved = await save.mutateAsync({ ...toPayoutInput(data, providers), currentPassword: password });
      reset({ ...emptyPayout, method: data.method });
      setPassword("");
      toast.success(
        saved.payout.pendingChange
          ? "New payout account submitted. ChooLink will check it before payouts go there."
          : saved.payout.status === "ACTIVE"
            ? "Payout account saved and active."
            : saved.payout.status === "FAILED"
              ? "Saved, but Paystack refused the account. See the reason above."
              : "Payout account saved.",
      );
    } catch (error) {
      const passwordField =
        error instanceof ApiError && error.details.find((d) => d.field === "currentPassword");
      if (passwordField) setPasswordError(passwordField.message);
      else if (!applyApiErrors(error, setError, FIELDS)) setFormError(errorMessage(error));
    }
  }

  return (
    <Card className="p-4 md:p-5">
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
        <h2 className="text-[18px] leading-6 font-bold text-navy">
          {isChange ? "Change payout account" : "Add your payout account"}
        </h2>
        {isChange ? (
          <p className="text-[15px] leading-[22px] text-ink-muted">
            To protect your money, a new account is checked by ChooLink (we may call you) before
            payouts go there. Until then they keep going to your current account.
          </p>
        ) : null}
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <PayoutFields
          values={values}
          errors={{
            bankCode: errors.bankCode?.message,
            accountNumber: errors.accountNumber?.message,
            accountName: errors.accountName?.message,
          }}
          onChange={(change) => {
            for (const [key, value] of Object.entries(change))
              setValue(key as keyof PayoutValues, value as never, {
                shouldDirty: true,
                shouldValidate: key === "bankCode" && Boolean(value),
              });
          }}
          accountNumberInput={register("accountNumber")}
          accountNameInput={register("accountName")}
        />
        <FormField
          label="Your password"
          help="We ask for it because this decides where your money goes."
          error={passwordError ?? undefined}
        >
          {(control) => (
            <PasswordInput
              {...control}
              autoComplete="current-password"
              maxLength={200}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </FormField>
        <NetworkButton
          type="submit"
          className="w-fit"
          loading={isSubmitting}
          loadingLabel="Saving…"
        >
          Save payout account
        </NetworkButton>
      </form>
    </Card>
  );
}

export function PayoutSettings() {
  const { active } = useVendor();
  const query = useMyVendor(active.id);

  if (active.role !== "OWNER") {
    return (
      <AccessDenied
        title="Only the owner can see payout details"
        description="Ask the owner of this store if something needs changing."
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <VendorPageHeader
        title="Payout"
        description="Manage where your share of paid orders is settled. Your account details stay private."
      />
      {query.isPending ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <>
          <Current vendor={query.data} />
          <PendingChange vendor={query.data} />
          <UpdateForm vendor={query.data} />
        </>
      )}
    </div>
  );
}
