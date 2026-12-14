"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { MoneyInput, PercentInput } from "@/components/ui/MoneyInput";
import { RadioCardGroup } from "@/components/ui/RadioCardGroup";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { errorMessage } from "@/lib/api/errors";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import type { PushHealthDto, SettingDto } from "@/lib/api/types/admin";
import { formatGhs, pesewasToGhs } from "@/lib/format/money";
import { useAdminGet, useAdminWrite } from "../data";
import { ActionDialog, AdminPage } from "../ui";

const GROUPS: { prefix: string; title: string; extraPrefixes?: string[] }[] = [
  { prefix: "commission.", extraPrefixes: ["payments."], title: "Commission & payments" },
  { prefix: "orders.", title: "Orders" },
  { prefix: "pay_for_me.", title: "Pay for Me" },
  { prefix: "community.", title: "Community" },
  { prefix: "marketplace.", title: "Marketplace" },
  { prefix: "support.", title: "Support" },
  { prefix: "refunds.", title: "Refunds" },
  { prefix: "vendor_debt.", title: "Vendor debt" },
  { prefix: "notifications.", title: "Notifications" },
  { prefix: "maintenance.", title: "Maintenance" },
];

/** Settings that change what people pay, so saving them asks for confirmation. */
const confirmsChange = (s: SettingDto) =>
  s.type === "percent" ||
  s.type === "ghs" ||
  s.key === "payments.paystack_fee_payer" ||
  s.key === "refunds.customer_fee_policy";

const label = (key: string) => {
  const name = (key.split(".")[1] ?? key).replace(/_(percent|ghs)$/, "");
  return name.charAt(0).toUpperCase() + name.slice(1).replace(/_/g, " ");
};

const settingLabel = (setting: SettingDto) =>
  setting.key === "refunds.customer_fee_policy"
    ? "Refund of the customer's Paystack fee"
    : (setting.label ?? label(setting.key));

/** How a value reads in a sentence: "7.5%", "GH₵1.50", or as typed. */
function shown(setting: SettingDto, value: string): string {
  if (value === "") return "empty";
  if (setting.type === "percent") return `${value}%`;
  if (setting.type === "ghs") return formatGhs(Number(value).toFixed(2));
  if (setting.type === "choice") {
    return setting.options?.find((option) => option.value === value)?.label ?? value;
  }
  return value;
}

function SettingRow({
  setting,
  disabled = false,
  disabledNote,
  onDraftChange,
}: {
  setting: SettingDto;
  disabled?: boolean;
  disabledNote?: string;
  onDraftChange?: (value: string) => void;
}) {
  const write = useAdminWrite();
  const initial = setting.value === null ? "" : String(setting.value);
  const [savedText, setSavedText] = useState(initial);
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const id = `setting-${setting.key}`;
  const dirty = setting.type !== "bool" && text.trim() !== savedText;
  const guard = useUnsavedChanges(dirty && !pending);
  const change = (value: string) => {
    setText(value);
    setError(null);
    onDraftChange?.(value);
  };

  async function save(value: unknown) {
    setPending(true);
    setError(null);
    try {
      await write.mutateAsync({
        method: "put",
        path: `admin/settings/${setting.key}`,
        body: { value },
        fallback: "Setting saved.",
      });
      if (setting.type !== "bool") setSavedText(value === null ? "" : String(value));
    } catch (err) {
      setError(errorMessage(err));
      throw err;
    } finally {
      setPending(false);
    }
  }

  function parsed(): { ok: true; value: unknown } | { ok: false; message: string } {
    if (setting.type === "int") {
      if (!/^\d+$/.test(text.trim())) return { ok: false, message: "Enter a whole number." };
      const n = Number(text.trim());
      const min = setting.key === "refunds.working_days" ? 1 : setting.min;
      const max = setting.key === "refunds.working_days" ? 14 : setting.max;
      if (min !== undefined && (n < min || n > (max ?? n)))
        return { ok: false, message: `Enter a number from ${min} to ${max}.` };
      return { ok: true, value: n };
    }
    if (setting.type === "percent" || setting.type === "ghs") {
      // at most two decimals, as the API requires (10 = 10%, 7.5 = 7.5%; 1.50 = GH₵1.50)
      if (!/^\d+(\.\d{1,2})?$/.test(text.trim()))
        return { ok: false, message: "Enter a number with at most 2 decimals." };
      const n = Number(text.trim());
      if (setting.min !== undefined && (n < setting.min || n > (setting.max ?? n)))
        return {
          ok: false,
          message: `Enter ${shown(setting, String(setting.min))} to ${shown(setting, String(setting.max))}.`,
        };
      return { ok: true, value: n };
    }
    if (setting.type === "choice") {
      if (!setting.options?.some((option) => option.value === text.trim())) {
        return { ok: false, message: "Choose a valid option." };
      }
      return { ok: true, value: text.trim() };
    }
    return { ok: true, value: text.trim() === "" ? null : text.trim() };
  }

  const settingName = settingLabel(setting);
  const header = (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-semibold text-navy">{settingName}</span>
      {setting.isDefault ? <Badge tone="neutral">Default</Badge> : null}
      <code className="text-[12px] text-ink-muted">{setting.key}</code>
    </div>
  );

  if (setting.type === "bool") {
    return (
      <>
        <li className="flex items-start justify-between gap-4 py-4">
          <div className="flex flex-col gap-1">
            {header}
            <p id={`${id}-help`} className="text-[13px] leading-[18px] text-ink-muted">
              {setting.description}
            </p>
            {error ? (
              <p role="alert" className="text-[13px] font-semibold text-danger">
                {error}
              </p>
            ) : null}
          </div>
          <Switch
            checked={Boolean(setting.value)}
            disabled={pending}
            aria-label={settingName}
            aria-describedby={`${id}-help`}
            onCheckedChange={(on) => void save(on).catch(() => undefined)}
          />
        </li>
        {guard}
      </>
    );
  }

  const dirtyText = text.trim() !== savedText;
  const unit = setting.type === "percent" || setting.type === "ghs";
  const hint = unit
    ? `${shown(setting, String(setting.min))} to ${shown(setting, String(setting.max))} · default ${shown(setting, String(setting.default))}`
    : setting.type === "int"
      ? `${setting.key === "refunds.working_days" ? "1 to 14" : `${setting.min} to ${setting.max}`} · default ${String(setting.default)}`
      : setting.type === "choice"
        ? `Default ${shown(setting, String(setting.default))}`
        : setting.default === null
        ? "Empty by default"
        : `Default ${String(setting.default)}`;

  return (
    <li className="flex flex-col gap-2 py-4">
      {header}
      <FormField
        label={settingName}
        help={`${setting.description} (${hint})`}
        error={error ?? undefined}
        className="[&>label]:sr-only"
      >
        {(c) => (
          <div className="flex flex-wrap items-center gap-3">
            {setting.type === "choice" ? (
              <RadioCardGroup
                label={settingName}
                value={text}
                onValueChange={change}
                options={setting.options ?? []}
                columns={2}
                className="w-full"
              />
            ) : unit ? (
              <div className="w-36">
                {setting.type === "percent" ? (
                  <PercentInput
                    {...c}
                    disabled={disabled}
                    value={text}
                    onChange={(e) => change(e.target.value)}
                  />
                ) : (
                  <MoneyInput
                    {...c}
                    disabled={disabled}
                    value={text}
                    onChange={(e) => change(e.target.value)}
                  />
                )}
              </div>
            ) : (
              <Input
                {...c}
                inputMode={setting.type === "int" ? "numeric" : undefined}
                className={setting.type === "int" ? "w-36" : "w-full max-w-md"}
                disabled={disabled}
                value={text}
                onChange={(e) => change(e.target.value)}
              />
            )}
            <NetworkButton
              variant="outline"
              disabled={disabled || !dirtyText}
              loading={pending && !confirming}
              loadingLabel="Saving…"
              onClick={() => {
                const p = parsed();
                if (!p.ok) {
                  setError(p.message);
                  return;
                }
                if (confirmsChange(setting)) setConfirming(true);
                else void save(p.value).catch(() => undefined);
              }}
            >
              Save
            </NetworkButton>
          </div>
        )}
      </FormField>
      {disabledNote ? (
        <p className="text-[13px] leading-[18px] text-ink-muted">{disabledNote}</p>
      ) : null}
      <ActionDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Change ${settingName.toLowerCase()}?`}
        description={
          setting.key === "payments.paystack_fee_payer"
            ? "This changes what customers are charged on new payments. Payments already open are not affected."
            : `From ${shown(setting, initial)} to ${shown(setting, text.trim())}. This applies to new orders only; orders already placed keep their rate.`
        }
        confirmLabel="Save change"
        onConfirm={() => {
          const p = parsed();
          return p.ok ? save(p.value) : Promise.reject(new Error(p.message));
        }}
      />
      {guard}
    </li>
  );
}

function SettingGroup({
  group,
  items,
  refundFeeSetting,
}: {
  group: (typeof GROUPS)[number];
  items: SettingDto[];
  refundFeeSetting?: SettingDto;
}) {
  const payerSetting = items.find((setting) => setting.key === "payments.paystack_fee_payer");
  const feeSetting = items.find((setting) => setting.key === "payments.customer_fee_percent");

  return (
    <Card className="flex flex-col px-4 md:px-5">
      <h2 className="pt-4 text-[18px] leading-6 font-bold text-navy">{group.title}</h2>
      <ul className="flex flex-col divide-y divide-line">
        {items.map((setting) => {
          if (setting.key === "payments.paystack_fee_payer" && feeSetting) {
            return (
              <div key={`${setting.key}:${String(setting.value)}:${String(feeSetting.value)}`}>
                <PaystackFeeSettings payerSetting={setting} feeSetting={feeSetting} />
                {group.prefix === "commission." && refundFeeSetting ? (
                  <SettingRow
                    key={`${refundFeeSetting.key}:${String(refundFeeSetting.value)}`}
                    setting={refundFeeSetting}
                  />
                ) : null}
              </div>
            );
          }
          if (setting.key === "payments.customer_fee_percent" && payerSetting) return null;
          if (setting.key === "refunds.customer_fee_policy" && group.prefix !== "commission.") return null;
          return (
            <SettingRow
              key={`${setting.key}:${String(setting.value)}`}
              setting={setting}
            />
          );
        })}
      </ul>
    </Card>
  );
}

function PaystackFeeSettings({
  payerSetting,
  feeSetting,
}: {
  payerSetting: SettingDto;
  feeSetting: SettingDto;
}) {
  const [payerDraft, setPayerDraft] = useState(
    String(payerSetting.value ?? payerSetting.default ?? "PLATFORM"),
  );
  const [percentDraft, setPercentDraft] = useState(
    String(feeSetting.value ?? feeSetting.default ?? ""),
  );
  const examplePercent = Number(percentDraft.trim());
  const validExamplePercent =
    /^\d+(\.\d{1,2})?$/.test(percentDraft.trim()) &&
    examplePercent >= (feeSetting.min ?? 0) &&
    examplePercent <= (feeSetting.max ?? 20);
  const feePesewas = validExamplePercent
    ? Math.floor((1000 * Math.round(examplePercent * 100) + 5000) / 10000)
    : null;
  const chargeExample =
    payerDraft === "CUSTOMER" && feePesewas === null
      ? "Enter a valid percentage to preview the charge."
      : payerDraft === "CUSTOMER"
        ? `A GH₵10.00 order is charged ${formatGhs(pesewasToGhs(1000 + (feePesewas ?? 0)))} on Paystack's checkout`
        : "A GH₵10.00 order is charged GH₵10.00";

  return (
    <>
      <SettingRow setting={payerSetting} onDraftChange={setPayerDraft} />
      <SettingRow
        setting={feeSetting}
        disabled={payerDraft !== "CUSTOMER"}
        disabledNote={
          payerDraft !== "CUSTOMER"
            ? "Used only when the customer pays the Paystack fee"
            : undefined
        }
        onDraftChange={setPercentDraft}
      />
      <li className="border-t border-line py-3 text-[14px] leading-5 text-ink-muted" aria-live="polite">
        {chargeExample}
      </li>
    </>
  );
}

function Health() {
  const health = useAdminGet<PushHealthDto>("admin/push/health");
  if (health.isPending) return <Skeleton className="h-32 rounded-xl" />;
  if (health.isError)
    return <ErrorState error={health.error} onRetry={() => void health.refetch()} />;
  const { push, sms } = health.data;
  const counts = (m: Record<string, number>) =>
    Object.keys(m).length
      ? Object.entries(m)
          .map(([k, n]) => `${k.toLowerCase()} ${n}`)
          .join(" · ")
      : "none";
  const pushInfo = Object.entries(push).filter(([k]) => k !== "last24h");
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="flex flex-col gap-2 p-4">
        <h3 className="font-bold text-navy">Push notifications</h3>
        <ul className="text-[15px]">
          {pushInfo.map(([k, v]) => (
            <li key={k}>
              {k}: <span className="font-semibold">{String(v)}</span>
            </li>
          ))}
          <li>Last 24 hours: {counts(push.last24h)}</li>
        </ul>
      </Card>
      <Card className="flex flex-col gap-2 p-4">
        <h3 className="font-bold text-navy">SMS</h3>
        <ul className="text-[15px]">
          <li>
            Provider: <span className="font-semibold">{sms.provider}</span>
          </li>
          <li>Last 24 hours: {counts(sms.last24h)}</li>
        </ul>
        {sms.recentFailures.length ? (
          <ul className="flex flex-col gap-1 text-[13px] text-danger">
            {sms.recentFailures.map((f, i) => (
              <li key={i}>{Object.values(f).filter(Boolean).map(String).join(" · ")}</li>
            ))}
          </ul>
        ) : null}
      </Card>
    </div>
  );
}

export function SettingsView() {
  const query = useAdminGet<SettingDto[]>("admin/settings");
  return (
    <AdminPage
      title="Settings"
      description="Business rules that apply without a new release. Every change is in the audit log."
    >
      {query.isPending ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        (() => {
          const refundFeeSetting = query.data.find(
            (setting) => setting.key === "refunds.customer_fee_policy",
          );
          return GROUPS.map((g) => {
            const items = query.data.filter(
              (s) =>
                s.key.startsWith(g.prefix) ||
                g.extraPrefixes?.some((prefix) => s.key.startsWith(prefix)),
            );
            if (!items.length) return null;
            return (
              <SettingGroup
                key={g.prefix}
                group={g}
                items={items}
                refundFeeSetting={refundFeeSetting}
              />
            );
          });
        })()
      )}
      <section aria-labelledby="health" className="flex flex-col gap-3">
        <h2 id="health" className="text-[18px] leading-6 font-bold text-navy">
          Notification health
        </h2>
        <Health />
      </section>
    </AdminPage>
  );
}
