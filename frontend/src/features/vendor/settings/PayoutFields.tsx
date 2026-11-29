"use client";

import { z } from "@/lib/zod";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { RadioCardGroup } from "@/components/ui/RadioCardGroup";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import type { PayoutInput, PayoutMethod } from "@/lib/api/types/vendor";
import { usePayoutBanks } from "../hooks";

/** Mirrors readPayout() in vendor.controller.ts. */
export const payoutSchema = z.object({
  method: z.enum(["MOBILE_MONEY", "BANK"]),
  bankCode: z.string().min(1, "Choose the provider."),
  accountNumber: z
    .string()
    .transform((v) => v.replace(/[\s-]/g, ""))
    .refine(
      (v) => /^\d{6,20}$/.test(v),
      "Enter 6 to 20 digits (for Mobile Money, the wallet number like 0241234567).",
    ),
  accountName: z.string().trim().min(2, "Enter the name on the account.").max(120),
});
export type PayoutValues = z.input<typeof payoutSchema>;

export const emptyPayout: PayoutValues = {
  method: "MOBILE_MONEY",
  bankCode: "",
  accountNumber: "",
  accountName: "",
};

/** Turns form values into the API body, finding the provider's name in the list the API gave. */
export function toPayoutInput(
  values: z.output<typeof payoutSchema>,
  providers: { name: string; code: string }[],
): PayoutInput {
  return {
    method: values.method,
    bankCode: values.bankCode,
    bankName: providers.find((p) => p.code === values.bankCode)?.name ?? values.bankCode,
    accountNumber: values.accountNumber,
    accountName: values.accountName.trim(),
  };
}

export function useProviders(method: PayoutMethod) {
  const banks = usePayoutBanks();
  const list = method === "MOBILE_MONEY" ? banks.data?.mobileMoney : banks.data?.banks;
  return { banks, providers: list ?? [] };
}

type Props = {
  values: PayoutValues;
  errors: Partial<Record<keyof PayoutValues, string | undefined>>;
  onChange: (change: Partial<PayoutValues>) => void;
  /** Registered text inputs from react-hook-form for the two typed fields. */
  accountNumberInput: React.InputHTMLAttributes<HTMLInputElement> & {
    ref?: React.Ref<HTMLInputElement>;
  };
  accountNameInput: React.InputHTMLAttributes<HTMLInputElement> & {
    ref?: React.Ref<HTMLInputElement>;
  };
};

/** Method, provider from GET /payout/banks, account number and name. */
export function PayoutFields({
  values,
  errors,
  onChange,
  accountNumberInput,
  accountNameInput,
}: Props) {
  const { banks, providers } = useProviders(values.method);
  const momo = values.method === "MOBILE_MONEY";

  return (
    <div className="flex flex-col gap-4">
      <RadioCardGroup
        label="Where should ChooLink pay you?"
        columns={2}
        value={values.method}
        onValueChange={(method) => onChange({ method: method as PayoutMethod, bankCode: "" })}
        options={[
          {
            value: "MOBILE_MONEY",
            label: "Mobile Money",
            description: "MTN, Telecel or AirtelTigo wallet",
          },
          { value: "BANK", label: "Bank account", description: "Any Ghana bank" },
        ]}
      />
      {banks.isError ? (
        <div className="flex flex-col gap-2">
          <ErrorState
            title="We couldn't load the providers"
            error={banks.error}
            onRetry={() => void banks.refetch()}
            retrying={banks.isFetching}
          />
          {errors.bankCode ? (
            <p role="alert" className="text-[13px] leading-[18px] font-semibold text-danger">
              {errors.bankCode}
            </p>
          ) : null}
        </div>
      ) : (
        <FormField label={momo ? "Network" : "Bank"} error={errors.bankCode} required>
          {(c) =>
            banks.isPending ? (
              <Skeleton className="h-11 rounded-lg" />
            ) : (
              <Select
                id={c.id}
                placeholder={momo ? "Choose the network" : "Choose the bank"}
                value={values.bankCode || undefined}
                onValueChange={(bankCode) => onChange({ bankCode })}
                options={providers.map((p) => ({ value: p.code, label: p.name }))}
              />
            )
          }
        </FormField>
      )}
      <FormField
        label={momo ? "Wallet number" : "Account number"}
        error={errors.accountNumber}
        required
      >
        {(c) => (
          <Input
            {...c}
            inputMode="numeric"
            autoComplete="off"
            placeholder={momo ? "024 123 4567" : undefined}
            {...accountNumberInput}
          />
        )}
      </FormField>
      <FormField
        label="Account name"
        help="Exactly as the bank or network has it, so payments are not refused."
        error={errors.accountName}
        required
      >
        {(c) => <Input {...c} autoComplete="name" {...accountNameInput} />}
      </FormField>
    </div>
  );
}
