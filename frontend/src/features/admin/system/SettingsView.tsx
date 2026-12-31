"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { MoneyInput, PercentInput } from "@/components/ui/MoneyInput";
import { RadioCardGroup } from "@/components/ui/RadioCardGroup";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { Select } from "@/components/ui/Select";
import { errorMessage } from "@/lib/api/errors";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import type { PushHealthDto, SettingDto } from "@/lib/api/types/admin";
import type { ProtectedSettingChangeDto, ProtectedSettingChangesDto } from "@/lib/api/types/finance";
import { formatGhs, pesewasToGhs, toMoneyString } from "@/lib/format/money";
import { useAdminGet, useAdminWrite } from "../data";
import { ActionDialog, AdminPage } from "../ui";

const GROUPS: { prefix: string; title: string; extraPrefixes?: string[] }[] = [
  { prefix: "commission.", extraPrefixes: ["payments."], title: "Commission & payments" },
  { prefix: "orders.", title: "Orders" },
  { prefix: "pay_for_me.", title: "Pay for Me" },
  { prefix: "community.", title: "Community" },
  { prefix: "marketplace.", title: "Marketplace" },
  { prefix: "reviews.", title: "Reviews" },
  { prefix: "vendors.", title: "Vendor reliability" },
  { prefix: "support.", title: "Support" },
  { prefix: "refunds.", title: "Refunds" },
  { prefix: "expenses.", title: "Expenses and approvals" },
  { prefix: "finance.", title: "Finance" },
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

function getSettingGroups(settings: SettingDto[]) {
  const known = GROUPS.map((group) => ({
    group,
    items: settings.filter(
      (setting) =>
        setting.key.startsWith(group.prefix) ||
        group.extraPrefixes?.some((prefix) => setting.key.startsWith(prefix)),
    ),
  }));
  const isKnown = (setting: SettingDto) =>
    GROUPS.some(
      (group) =>
        setting.key.startsWith(group.prefix) ||
        group.extraPrefixes?.some((prefix) => setting.key.startsWith(prefix)),
    );
  const extra = new Map<string, { group: { prefix: string; title: string }; items: SettingDto[] }>();
  for (const setting of settings.filter((item) => !isKnown(item))) {
    const namespace = setting.key.split(".")[0] || "other";
    const prefix = `${namespace}.`;
    const existing = extra.get(prefix);
    if (existing) {
      existing.items.push(setting);
    } else {
      extra.set(prefix, {
        group: {
          prefix,
          title: namespace.charAt(0).toUpperCase() + namespace.slice(1).replace(/_/g, " "),
        },
        items: [setting],
      });
    }
  }
  return [...known.filter(({ items }) => items.length > 0), ...extra.values()];
}

/** How a value reads in a sentence: "7.5%", "GH₵1.50", or as typed. */
function shown(setting: SettingDto, value: string): string {
  if (value === "") return "empty";
  if (setting.type === "percent") return `${value}%`;
  if (setting.type === "ghs") return formatGhs(toMoneyString(value));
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
  highlighted = false,
  pendingChange = false,
}: {
  setting: SettingDto;
  disabled?: boolean;
  disabledNote?: string;
  onDraftChange?: (value: string) => void;
  highlighted?: boolean;
  pendingChange?: boolean;
}) {
  const write = useAdminWrite();
  const initial = setting.value === null ? "" : String(setting.value);
  const [savedText, setSavedText] = useState(initial);
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [waitingForApproval, setWaitingForApproval] = useState(pendingChange);
  const locked = pendingChange || waitingForApproval;
  const id = `setting-${setting.key}`;
  const rowFocus = {
    id: `setting-${encodeURIComponent(setting.key)}`,
    tabIndex: -1 as const,
    className: "-mx-3 rounded-lg border border-transparent px-3 focus:outline-none",
  };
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
      const response = await write.mutateAsync({
        method: "put",
        path: `admin/settings/${setting.key}`,
        body: { value },
        fallback: "Setting saved.",
      });
      const responseData = response.data as { pending?: boolean } | undefined;
      if (responseData?.pending) {
        setWaitingForApproval(true);
        if (setting.type !== "bool") setText(savedText);
      } else {
        setWaitingForApproval(false);
        if (setting.type !== "bool") setSavedText(value === null ? "" : String(value));
      }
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
  if (setting.type === "bool") {
    return (
      <>
        <li {...rowFocus} className={`${rowFocus.className} flex items-start justify-between gap-4 py-4`}>
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`font-semibold text-navy ${
                  highlighted ? "setting-search-underline" : ""
                }`}
              >
                {settingName}
              </span>
              {setting.isDefault ? <Badge tone="neutral">Default</Badge> : null}
              {waitingForApproval || pendingChange ? <Badge tone="warning">Change waiting</Badge> : null}
              <code className="text-[12px] text-ink-muted">{setting.key}</code>
            </div>
            <p id={`${id}-help`} className="text-[13px] leading-[18px] text-ink-muted">
              {setting.description}
            </p>
            {locked ? (
              <p className="text-[13px] font-semibold text-warning">Sent for approval: another super administrator must approve this change.</p>
            ) : null}
            {error ? (
              <p role="alert" className="text-[13px] font-semibold text-danger">
                {error}
              </p>
            ) : null}
          </div>
          <Switch
            checked={Boolean(setting.value)}
            disabled={pending || locked}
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
    <li {...rowFocus} className={`${rowFocus.className} flex flex-col gap-2 py-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`font-semibold text-navy ${
            highlighted ? "setting-search-underline" : ""
          }`}
        >
          {settingName}
        </span>
        {setting.isDefault ? <Badge tone="neutral">Default</Badge> : null}
        {waitingForApproval || pendingChange ? <Badge tone="warning">Change waiting</Badge> : null}
        <code className="text-[12px] text-ink-muted">{setting.key}</code>
      </div>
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
                onValueChange={locked ? () => undefined : change}
                options={setting.options ?? []}
                columns={2}
                className="w-full"
              />
            ) : unit ? (
              <div className="w-36">
                {setting.type === "percent" ? (
                  <PercentInput
                    {...c}
                    disabled={disabled || locked}
                    value={text}
                    onChange={(e) => change(e.target.value)}
                  />
                ) : (
                  <MoneyInput
                    {...c}
                    disabled={disabled || locked}
                    value={text}
                    onChange={(e) => change(e.target.value)}
                  />
                )}
              </div>
            ) : (
              <Input
                {...c}
                inputMode={setting.type === "int" ? "numeric" : undefined}
                type={setting.key === "finance.tracking_from" ? "date" : "text"}
                className={setting.type === "int" ? "w-36" : "w-full max-w-md"}
                disabled={disabled || locked}
                value={text}
                onChange={(e) => change(e.target.value)}
              />
            )}
            <NetworkButton
              variant="outline"
              disabled={disabled || locked || !dirtyText}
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
      {locked ? (
        <p className="text-[13px] font-semibold text-warning">Sent for approval: another super administrator must approve this change.</p>
      ) : null}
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
  highlightedKey,
  pendingSettingKeys,
}: {
  group: (typeof GROUPS)[number];
  items: SettingDto[];
  refundFeeSetting?: SettingDto;
  highlightedKey: string | null;
  pendingSettingKeys: ReadonlySet<string>;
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
                <PaystackFeeSettings
                  payerSetting={setting}
                  feeSetting={feeSetting}
                  highlightedKey={highlightedKey}
                  pendingSettingKeys={pendingSettingKeys}
                />
                {group.prefix === "commission." && refundFeeSetting ? (
                  <SettingRow
                    key={`${refundFeeSetting.key}:${String(refundFeeSetting.value)}`}
                    setting={refundFeeSetting}
                    highlighted={highlightedKey === refundFeeSetting.key}
                    pendingChange={pendingSettingKeys.has(refundFeeSetting.key)}
                  />
                ) : null}
              </div>
            );
          }
          if (setting.key === "payments.customer_fee_percent" && payerSetting) return null;
          if (
            setting.key === "refunds.customer_fee_policy" &&
            group.prefix !== "commission." &&
            refundFeeSetting &&
            payerSetting &&
            feeSetting
          )
            return null;
          return (
            <SettingRow
              key={`${setting.key}:${String(setting.value)}`}
              setting={setting}
              highlighted={highlightedKey === setting.key}
              pendingChange={pendingSettingKeys.has(setting.key)}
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
  highlightedKey,
  pendingSettingKeys,
}: {
  payerSetting: SettingDto;
  feeSetting: SettingDto;
  highlightedKey: string | null;
  pendingSettingKeys: ReadonlySet<string>;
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
      <SettingRow
        setting={payerSetting}
        onDraftChange={setPayerDraft}
        highlighted={highlightedKey === payerSetting.key}
        pendingChange={pendingSettingKeys.has(payerSetting.key)}
      />
      <SettingRow
        setting={feeSetting}
        disabled={payerDraft !== "CUSTOMER"}
        disabledNote={
          payerDraft !== "CUSTOMER"
            ? "Used only when the customer pays the Paystack fee"
            : undefined
        }
        onDraftChange={setPercentDraft}
        highlighted={highlightedKey === feeSetting.key}
        pendingChange={pendingSettingKeys.has(feeSetting.key)}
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
  const changesQuery = useAdminGet<ProtectedSettingChangesDto | ProtectedSettingChangeDto[]>("admin/settings/changes");
  const [search, setSearch] = useState("");
  const [headingFilter, setHeadingFilter] = useState("");
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const [focusSequence, setFocusSequence] = useState(0);

  const groups = useMemo(
    () => getSettingGroups(query.data ?? []),
    [query.data],
  );
  const settings = query.data ?? [];
  const protectedChanges = Array.isArray(changesQuery.data)
    ? changesQuery.data
    : changesQuery.data?.items ?? [];
  const pendingSettingKeys = new Set(
    protectedChanges.filter((change) => change.status === "PENDING").map((change) => change.setting),
  );
  const refundIsCombined = settings.some((setting) => setting.key === "refunds.customer_fee_policy") &&
    settings.some((setting) => setting.key === "payments.paystack_fee_payer") &&
    settings.some((setting) => setting.key === "payments.customer_fee_percent");
  const searchResults = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return [];
    return groups
      .flatMap(({ group, items }) =>
        items.map((setting) => {
          const displayGroup =
            refundIsCombined && setting.key === "refunds.customer_fee_policy"
              ? "commission."
              : group.prefix;
          const displayTitle =
            groups.find((candidate) => candidate.group.prefix === displayGroup)?.group.title ??
            group.title;
          return { setting, groupPrefix: displayGroup, groupTitle: displayTitle };
        }),
      )
      .filter(({ setting, groupTitle }) =>
        [settingLabel(setting), setting.key, setting.description, groupTitle]
          .join(" ")
          .toLocaleLowerCase()
          .includes(term),
      );
  }, [groups, refundIsCombined, search]);

  useEffect(() => {
    if (!highlightedKey) return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(`setting-${encodeURIComponent(highlightedKey)}`);
      if (!target) return;
      const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "center",
      });
      target.focus({ preventScroll: true });
    });
    const timeout = window.setTimeout(() => setHighlightedKey(null), 2500);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [highlightedKey, headingFilter, focusSequence]);

  function goToSetting(setting: SettingDto, groupPrefix: string) {
    setHeadingFilter(groupPrefix);
    setSearch("");
    setHighlightedKey(setting.key);
    setFocusSequence((sequence) => sequence + 1);
  }

  return (
    <AdminPage
      title="Settings"
      description="Business rules that apply without a new release. Every change is in the audit log."
      actions={<Button asChild variant="outline"><Link href="/admin/settings/approvals">Approvals</Link></Button>}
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
          const visibleGroups = headingFilter
            ? groups.filter(({ group }) => group.prefix === headingFilter)
            : groups;
          return (
            <>
              <Card className="relative z-20 flex flex-col gap-4 p-4 md:p-5">
                <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(14rem,0.65fr)] md:items-end">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="settings-search"
                      className="text-[13px] leading-[18px] font-semibold text-ink-muted"
                    >
                      Search settings
                    </label>
                    <div className="relative">
                      <Search
                        size={18}
                        aria-hidden
                        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
                      />
                      <Input
                        id="settings-search"
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search by setting name, description or key"
                        className="pl-10"
                        autoComplete="off"
                        aria-controls="settings-search-results"
                        aria-expanded={search.trim().length > 0}
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="settings-heading-filter"
                      className="text-[13px] leading-[18px] font-semibold text-ink-muted"
                    >
                      Filter by heading
                    </label>
                    <Select
                      id="settings-heading-filter"
                      value={headingFilter || "__all_settings"}
                      onValueChange={(value) => {
                        setHeadingFilter(value === "__all_settings" ? "" : value);
                        setHighlightedKey(null);
                      }}
                      options={[
                        { value: "__all_settings", label: "All settings" },
                        ...groups.map(({ group }) => ({
                          value: group.prefix,
                          label: group.title,
                        })),
                      ]}
                    />
                  </div>
                </div>
                {search.trim() ? (
                  <div
                    id="settings-search-results"
                    role="region"
                    aria-label="Matching settings"
                    className="flex flex-col gap-1"
                  >
                    {searchResults.length ? (
                      <>
                        <p className="text-[12px] leading-4 text-ink-muted">
                          {searchResults.length}{" "}
                          {searchResults.length === 1 ? "setting matches" : "settings match"}.
                          Choose a setting to jump to it.
                        </p>
                        <ul className="grid max-h-80 gap-1 overflow-y-auto sm:grid-cols-2">
                          {searchResults.map(({ setting, groupPrefix, groupTitle }) => (
                            <li key={`${groupPrefix}:${setting.key}`}>
                              <Button
                                type="button"
                                variant="ghost"
                                className="h-auto min-h-11 w-full justify-start whitespace-normal px-3 py-2 text-left"
                                onClick={() => goToSetting(setting, groupPrefix)}
                              >
                                <span className="flex min-w-0 flex-col items-start gap-0.5">
                                  <span className="font-semibold text-navy">
                                    {settingLabel(setting)}
                                  </span>
                                  <span className="text-[12px] font-normal text-ink-muted">
                                    {groupTitle} · {setting.key}
                                  </span>
                                </span>
                              </Button>
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : (
                      <p className="rounded-lg bg-navy-50 px-3 py-2 text-[14px] text-ink-muted">
                        No settings match “{search.trim()}”.
                      </p>
                    )}
                  </div>
                ) : null}
              </Card>
              {visibleGroups.map(({ group, items }) => {
            return (
              <SettingGroup
                key={group.prefix}
                group={group}
                items={items}
                refundFeeSetting={group.prefix === "commission." ? refundFeeSetting : undefined}
                highlightedKey={highlightedKey}
                pendingSettingKeys={pendingSettingKeys}
              />
            );
              })}
              {visibleGroups.length === 0 ? (
                <p className="rounded-xl border border-line bg-white p-4 text-[14px] text-ink-muted">
                  No settings are available under this heading.
                </p>
              ) : null}
            </>
          );
        })()
      )}
      {changesQuery.isError ? (
        <ErrorState
          error={changesQuery.error}
          onRetry={() => void changesQuery.refetch()}
          retrying={changesQuery.isFetching}
        />
      ) : null}
      <section aria-labelledby="health" className="flex flex-col gap-3">
        <h2 id="health" className="text-[18px] leading-6 font-bold text-navy">
          Notification health
        </h2>
        <Health />
      </section>
    </AdminPage>
  );
}
