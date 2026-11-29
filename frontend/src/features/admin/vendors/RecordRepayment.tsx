"use client";

import { useState } from "react";
import { FormField } from "@/components/ui/FormField";
import { MoneyInput } from "@/components/ui/MoneyInput";
import type { AdminVendorBalanceItemDto, AdminVendorBalancesDto } from "@/lib/api/types/admin";
import { formatGhs, toMoneyString } from "@/lib/format/money";
import { toast } from "@/lib/toast";
import { useAdminWrite } from "../data";
import { ActionDialog, FormProblem } from "../ui";

function isBalances(value: unknown): value is AdminVendorBalancesDto {
  if (
    typeof value !== "object" ||
    value === null ||
    !("items" in value) ||
    !("totalOwedGhs" in value) ||
    typeof value.totalOwedGhs !== "string"
  )
    return false;
  const items = value.items;
  return Array.isArray(items) && items.every(
    (item) =>
      typeof item === "object" &&
      item !== null &&
      "vendorId" in item &&
      "onHold" in item,
  );
}

export function RecordRepayment({
  balance,
  disabled,
  label = "Record repayment",
}: {
  balance: AdminVendorBalanceItemDto;
  disabled?: boolean;
  label?: string;
}) {
  const write = useAdminWrite();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");

  return (
    <>
      <button
        type="button"
        disabled={disabled || Number(balance.owedGhs) <= 0}
        onClick={() => setOpen(true)}
        className="min-h-9 rounded-lg border border-line px-3 text-[13px] font-semibold text-navy hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {label}
      </button>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title="Record a repayment"
        description={`Record money ${balance.vendorName} paid back to ChooLink. Outstanding balance: ${formatGhs(balance.owedGhs)}.`}
        confirmLabel="Record repayment"
        note={{
          label: "Note",
          min: 3,
          max: 300,
          placeholder: "MoMo from 024…, ref XYZ",
        }}
        onConfirm={async (note) => {
          const amountGhs = toMoneyString(amount);
          const value = Number(amountGhs);
          if (!amountGhs || value <= 0)
            throw new FormProblem("Enter the amount repaid.");
          if (value > Number(balance.owedGhs))
            throw new FormProblem(`The amount cannot exceed ${formatGhs(balance.owedGhs)}.`);
          const result = await write.mutateAsync({
            method: "post",
            path: `admin/vendors/${balance.vendorId}/recovery-payments`,
            body: { amountGhs, note },
            fallback: "Repayment recorded.",
          });
          if (balance.onHold && isBalances(result.data)) {
            const updated = result.data.items.find((item) => item.vendorId === balance.vendorId);
            if (!updated || !updated.onHold) toast.success("Store reopened.");
          }
          setAmount("");
        }}
      >
        <FormField
          label="Amount"
          help={`Maximum ${formatGhs(balance.owedGhs)}.`}
          required
        >
          {(control) => (
            <MoneyInput
              {...control}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </FormField>
      </ActionDialog>
    </>
  );
}
