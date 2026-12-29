"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight, Mail, MessageCircle, Smartphone, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { Textarea } from "@/components/ui/Textarea";
import { RateLimitNotice } from "@/components/shared/RateLimitNotice";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type {
  AdminMessageChannelContent,
  AdminMessageAudienceEntry,
  AdminMessageChannel,
  AdminMessageGroup,
  AdminMessageKind,
  AdminMessagePerson,
  AdminMessagePreviewDto,
  AdminMessageTestResult,
} from "@/lib/api/types/messages";
import { useSetting } from "@/lib/config/ConfigProvider";
import { cn } from "@/lib/utils";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { hasExternalSmsLink, smsMeasure } from "./message-utils";
import { AdminPage } from "../ui";

type AudienceDraft = {
  on: boolean;
  mode: "ALL" | "SELECTED";
  selected: AdminMessagePerson[];
  search: string;
  page: number;
  statuses: string[];
  includeStaff: boolean;
};
type AudienceDrafts = Record<AdminMessageGroup, AudienceDraft>;
type DraftContent = {
  email: AdminMessageChannelContent;
  sms: AdminMessageChannelContent;
  push: AdminMessageChannelContent;
};

const GROUPS: { type: AdminMessageGroup; label: string }[] = [
  { type: "ADMIN", label: "Administrators" },
  { type: "VENDOR", label: "Vendors" },
  { type: "CUSTOMER", label: "Customers" },
];
const CHANNELS: { type: AdminMessageChannel; label: string; Icon: typeof Mail }[] = [
  { type: "EMAIL", label: "Email", Icon: Mail },
  { type: "SMS", label: "SMS", Icon: MessageCircle },
  { type: "PUSH", label: "Push", Icon: Smartphone },
];
const VENDOR_STATUSES = [
  { value: "VERIFIED", label: "Verified" },
  { value: "PENDING_REVIEW", label: "Pending review" },
  { value: "CHANGES_REQUESTED", label: "Changes requested" },
  { value: "REJECTED", label: "Rejected" },
  { value: "SUSPENDED", label: "Suspended" },
];
const initialAudience = (): AudienceDrafts => ({
  ADMIN: {
    on: false,
    mode: "ALL",
    selected: [],
    search: "",
    page: 1,
    statuses: [],
    includeStaff: false,
  },
  VENDOR: {
    on: false,
    mode: "ALL",
    selected: [],
    search: "",
    page: 1,
    statuses: ["VERIFIED"],
    includeStaff: false,
  },
  CUSTOMER: {
    on: false,
    mode: "ALL",
    selected: [],
    search: "",
    page: 1,
    statuses: [],
    includeStaff: false,
  },
});
const initialContent = (): DraftContent => ({ email: {}, sms: {}, push: { url: "/" } });

function ownPath(value: string) {
  return value.startsWith("/") && !value.startsWith("//") && !/[\s\\]/.test(value);
}

function makeIdempotencyKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

function channelKey(channel: AdminMessageChannel) {
  return channel.toLowerCase() as keyof DraftContent;
}

function contentForChannel(channel: AdminMessageChannel, content: DraftContent) {
  if (channel === "EMAIL") {
    const email = content.email;
    return {
      subject: email.subject,
      body: email.body,
      ...(email.actionLabel?.trim() && email.actionUrl?.trim()
        ? { actionLabel: email.actionLabel, actionUrl: email.actionUrl }
        : {}),
    };
  }
  if (channel === "SMS") return { text: content.sms.text };
  return {
    title: content.push.title,
    body: content.push.body,
    url: content.push.url?.trim() || "/",
  };
}

function makeAudience(audience: AudienceDrafts): AdminMessageAudienceEntry[] {
  return GROUPS.flatMap(({ type }) => {
    const item = audience[type];
    if (!item.on) return [];
    return [
      {
        type,
        mode: item.mode,
        ...(item.mode === "SELECTED" ? { ids: item.selected.map((person) => person.id) } : {}),
        ...(type === "VENDOR"
          ? item.mode === "ALL"
            ? { statuses: item.statuses, includeStaff: item.includeStaff }
            : { includeStaff: item.includeStaff }
          : {}),
      },
    ];
  });
}

function AudienceCard({
  type,
  label,
  audience,
  update,
  totalSelected,
}: {
  type: AdminMessageGroup;
  label: string;
  audience: AudienceDraft;
  update: (change: Partial<AudienceDraft>) => void;
  totalSelected: number;
}) {
  const debouncedSearch = useDebouncedValue(audience.search.trim(), 300);
  const search = useQuery({
    queryKey: ["admin", "message-audience", type, debouncedSearch, audience.page],
    queryFn: ({ signal }) =>
      api.get<AdminMessagePerson[]>("admin/messages/audience", {
        query: { type, q: debouncedSearch, page: audience.page, limit: 20 },
        signal,
      }),
    enabled: audience.on && audience.mode === "SELECTED",
    placeholderData: (previous) => previous,
  });
  const selectedIds = new Set(audience.selected.map((person) => person.id));
  const reachedLimit = totalSelected >= 500;

  function add(person: AdminMessagePerson) {
    if (selectedIds.has(person.id) || reachedLimit) return;
    update({ selected: [...audience.selected, person] });
  }

  return (
    <Card className="flex min-w-0 flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[16px] leading-5 font-bold text-navy">{label}</h3>
          {type === "VENDOR" ? (
            <p className="mt-1 text-[12px] leading-4 text-ink-muted">
              Test stores are never included.
            </p>
          ) : null}
        </div>
        <Switch
          checked={audience.on}
          aria-label={`Include ${label.toLowerCase()}`}
          onCheckedChange={(on) => update({ on })}
        />
      </div>
      {audience.on ? (
        <div className="flex flex-col gap-3">
          <div
            role="radiogroup"
            aria-label={`${label} audience mode`}
            className="flex flex-wrap gap-2"
          >
            {(["ALL", "SELECTED"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={audience.mode === mode}
                onClick={() => update({ mode })}
                className={cn(
                  "min-h-10 rounded-full border px-4 text-[14px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
                  audience.mode === mode
                    ? "border-navy bg-navy text-white"
                    : "border-line bg-white text-navy",
                )}
              >
                {mode === "ALL" ? "All" : "Choose specific"}
              </button>
            ))}
          </div>
          {type === "VENDOR" && audience.mode === "ALL" ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-[13px] font-semibold text-ink-muted">Store status</legend>
              {VENDOR_STATUSES.map((status) => (
                <label key={status.value} className="flex min-h-9 items-center gap-2 text-[14px]">
                  <input
                    type="checkbox"
                    checked={audience.statuses.includes(status.value)}
                    onChange={(event) =>
                      update({
                        statuses: event.target.checked
                          ? [...audience.statuses, status.value]
                          : audience.statuses.filter((value) => value !== status.value),
                      })
                    }
                    className="size-4 accent-navy"
                  />
                  {status.label}
                </label>
              ))}
            </fieldset>
          ) : null}
          {type === "VENDOR" ? (
            <label className="flex min-h-10 items-start gap-2 text-[14px] leading-5">
              <input
                type="checkbox"
                checked={audience.includeStaff}
                onChange={(event) => update({ includeStaff: event.target.checked })}
                className="mt-1 size-4 accent-navy"
              />
              Also message store staff, not only the owner
            </label>
          ) : null}
          {audience.mode === "SELECTED" ? (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-muted">
                Search {label.toLowerCase()}
                <Input
                  type="search"
                  value={audience.search}
                  placeholder="Search by name"
                  onChange={(event) => update({ search: event.target.value, page: 1 })}
                />
              </label>
              <p className="text-[12px] leading-4 text-ink-muted">
                {totalSelected} / 500 selected
                {reachedLimit ? " · Remove someone to add another." : ""}
              </p>
              {audience.selected.length > 0 ? (
                <ul aria-label={`Selected ${label.toLowerCase()}`} className="flex flex-wrap gap-2">
                  {audience.selected.map((person) => (
                    <li key={person.id}>
                      <button
                        type="button"
                        onClick={() =>
                          update({
                            selected: audience.selected.filter((item) => item.id !== person.id),
                          })
                        }
                        className="inline-flex min-h-9 items-center gap-1 rounded-full bg-navy-50 px-3 text-[13px] font-semibold text-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                        aria-label={`Remove ${person.name}`}
                      >
                        {person.name} <X size={14} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {search.isPending ? <Skeleton className="h-20 w-full" /> : null}
              {search.isError ? (
                <div className="flex flex-col gap-2">
                  <ErrorState
                    error={search.error}
                    onRetry={() => void search.refetch()}
                    retrying={search.isFetching}
                  />
                  <RateLimitNotice error={search.error} />
                </div>
              ) : null}
              {search.isSuccess && search.data.data.length === 0 ? (
                <EmptyState title="Nobody matches" description="Try another search." />
              ) : null}
              {search.data?.data.length ? (
                <ul className="flex flex-col divide-y divide-line">
                  {search.data.data.map((person) => {
                    const selected = selectedIds.has(person.id);
                    const reach = [
                      { label: "Confirmed email", value: person.reach.email },
                      { label: "Confirmed phone", value: person.reach.sms },
                    ];
                    return (
                      <li key={person.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{person.name}</p>
                          {person.detail ? (
                            <p className="text-[12px] leading-4 text-ink-muted">{person.detail}</p>
                          ) : null}
                          {person.email ? (
                            <p className="text-[12px] leading-4 text-ink-muted">{person.email}</p>
                          ) : null}
                          {person.phone ? (
                            <p className="text-[12px] leading-4 text-ink-muted">{person.phone}</p>
                          ) : null}
                          {type === "VENDOR" ? (
                            <p className="mt-1 flex flex-wrap items-center gap-1 text-[12px] text-ink-muted">
                              {person.status ?? "Status unavailable"}
                              {person.isTest ? <Badge tone="warning">Test store</Badge> : null}
                              {person.members !== undefined ? `${person.members} members` : ""}
                            </p>
                          ) : null}
                          <div className="mt-1 flex gap-2">
                            {reach.map(({ label: title, value }) => (
                              <span
                                key={title}
                                title={
                                  value
                                    ? title
                                    : `no confirmed ${title === "Confirmed email" ? "email" : "phone"}`
                                }
                                aria-label={
                                  value
                                    ? title
                                    : `No confirmed ${title === "Confirmed email" ? "email" : "phone"}`
                                }
                                className={value ? "text-success" : "text-ink-muted/50"}
                              >
                                {title === "Confirmed email" ? (
                                  <Mail size={14} aria-hidden />
                                ) : (
                                  <MessageCircle size={14} aria-hidden />
                                )}
                              </span>
                            ))}
                          </div>
                        </div>
                        <Button
                          variant={selected ? "outline" : "secondary"}
                          size="sm"
                          disabled={(!selected && reachedLimit) || search.isFetching}
                          onClick={() =>
                            selected
                              ? update({
                                  selected: audience.selected.filter(
                                    (item) => item.id !== person.id,
                                  ),
                                })
                              : add(person)
                          }
                        >
                          {selected ? "Remove" : "Add"}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {search.data?.meta?.totalPages && search.data.meta.totalPages > 1 ? (
                <div className="flex items-center justify-between gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={audience.page <= 1 || search.isFetching}
                    onClick={() => update({ page: audience.page - 1 })}
                  >
                    Previous
                  </Button>
                  <span className="text-[13px] text-ink-muted">
                    Page {search.data.meta.page ?? audience.page} of {search.data.meta.totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={audience.page >= search.data.meta.totalPages || search.isFetching}
                    onClick={() => update({ page: audience.page + 1 })}
                  >
                    Next
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

function EmailPreview({ email }: { email: AdminMessageChannelContent }) {
  return (
    <Card className="bg-white p-4">
      <p className="border-b border-line pb-2 text-[13px] text-ink-muted">
        Subject: <strong className="text-ink">{email.subject || "—"}</strong>
      </p>
      <div className="flex flex-col gap-3 py-3 text-[15px] leading-6">
        {(email.body ?? "").split(/\n\s*\n/).map((paragraph, index) => (
          <p key={index} className="whitespace-pre-wrap">
            {paragraph || " "}
          </p>
        ))}
      </div>
      {email.actionLabel && email.actionUrl ? (
        <div className="border-t border-line pt-3">
          <span className="inline-flex rounded-lg bg-navy px-4 py-2 font-semibold text-white">
            {email.actionLabel}
          </span>
        </div>
      ) : null}
    </Card>
  );
}

function PreviewContent({
  channels,
  content,
}: {
  channels: AdminMessageChannel[];
  content: DraftContent;
}) {
  return (
    <div className="flex flex-col gap-3">
      {channels.includes("EMAIL") ? (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold text-navy">Email</h3>
          <EmailPreview email={content.email} />
        </section>
      ) : null}
      {channels.includes("SMS") ? (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold text-navy">SMS</h3>
          <Card className="bg-white p-4 text-[15px] leading-6 whitespace-pre-wrap">
            {content.sms.text || "—"}
          </Card>
        </section>
      ) : null}
      {channels.includes("PUSH") ? (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold text-navy">Push notification</h3>
          <Card className="bg-white p-4">
            <p className="font-bold text-navy">{content.push.title || "—"}</p>
            <p className="mt-1 text-[14px] leading-5 whitespace-pre-wrap text-ink">
              {content.push.body || "—"}
            </p>
          </Card>
        </section>
      ) : null}
    </div>
  );
}

export function MessageCompose() {
  const router = useRouter();
  const allowPromoSms = useSetting("messages.allow_promotional_sms", false);
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<AdminMessageKind>("SERVICE");
  const [audience, setAudience] = useState<AudienceDrafts>(initialAudience);
  const [channels, setChannels] = useState<AdminMessageChannel[]>(["EMAIL"]);
  const [content, setContent] = useState<DraftContent>(initialContent);
  const [preview, setPreview] = useState<AdminMessagePreviewDto | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [typedCount, setTypedCount] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<AdminMessageTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [testRetry, setTestRetry] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [sendRetry, setSendRetry] = useState<number | null>(null);
  const idempotencyKey = useRef<string | null>(null);
  const sendLock = useRef(false);
  const totalSelected = Object.values(audience).reduce(
    (count, entry) => count + (entry.on && entry.mode === "SELECTED" ? entry.selected.length : 0),
    0,
  );
  const selectedAudience = useMemo(() => makeAudience(audience), [audience]);
  const previewRequest = useMutation({
    mutationFn: async () =>
      (
        await api.post<AdminMessagePreviewDto>("admin/messages/preview", {
          body: { kind, channels, audience: selectedAudience },
        })
      ).data,
    onSuccess: (data) => {
      setPreview(data);
      setPreviewError(null);
      setReviewed(false);
      setTypedCount("");
    },
    onError: (error) => setPreviewError(errorMessage(error)),
  });
  const testRequest = useMutation({
    mutationFn: async () =>
      (
        await api.post<AdminMessageTestResult>("admin/messages/test", {
          body: {
            kind,
            channels,
            ...Object.fromEntries(
              channels.map((channel) => [channelKey(channel), contentForChannel(channel, content)]),
            ),
          },
        })
      ).data,
    onSuccess: (data) => {
      setTestResult(data);
      setTestError(null);
      setTestRetry(null);
    },
    onError: (error) => {
      setTestError(errorMessage(error));
      setTestRetry(
        error instanceof ApiError && error.status === 429
          ? (error.retryAfterSeconds ?? null)
          : null,
      );
    },
  });

  function resetIdempotency() {
    idempotencyKey.current = null;
    setReviewed(false);
    setPreview(null);
    setPreviewError(null);
    setFormError(null);
  }

  function updateAudience(type: AdminMessageGroup, change: Partial<AudienceDraft>) {
    if (
      "on" in change ||
      "mode" in change ||
      "selected" in change ||
      "statuses" in change ||
      "includeStaff" in change
    ) {
      resetIdempotency();
    }
    setAudience((current) => ({ ...current, [type]: { ...current[type], ...change } }));
  }

  function updateContent(channel: keyof DraftContent, change: Partial<AdminMessageChannelContent>) {
    idempotencyKey.current = null;
    setFormError(null);
    setTestResult(null);
    setContent((current) => ({ ...current, [channel]: { ...current[channel], ...change } }));
  }

  function toggleChannel(channel: AdminMessageChannel) {
    resetIdempotency();
    setChannels((current) =>
      current.includes(channel)
        ? current.filter((item) => item !== channel)
        : [...current, channel],
    );
  }

  function validAudience() {
    return (
      selectedAudience.length > 0 &&
      selectedAudience.every(
        (entry) => entry.mode !== "SELECTED" || (entry.ids?.length ?? 0) > 0,
      ) &&
      (audience.VENDOR.mode !== "ALL" || !audience.VENDOR.on || audience.VENDOR.statuses.length > 0)
    );
  }

  function validateMessage() {
    if (channels.length === 0) return "Choose at least one channel.";
    if (channels.includes("EMAIL")) {
      const email = content.email;
      if ((email.subject?.trim().length ?? 0) < 3 || (email.subject?.length ?? 0) > 150)
        return "Email subject must be 3–150 characters.";
      if ((email.body?.trim().length ?? 0) < 5 || (email.body?.length ?? 0) > 5000)
        return "Email body must be 5–5,000 characters.";
      if (Boolean(email.actionLabel?.trim()) !== Boolean(email.actionUrl?.trim()))
        return "Add both the email button label and link, or leave both blank.";
      if (email.actionLabel && email.actionLabel.length > 40)
        return "Email button label must be 40 characters or fewer.";
    }
    if (channels.includes("SMS")) {
      const text = content.sms.text ?? "";
      if (!text.trim()) return "Enter the SMS message.";
      if (smsMeasure(text).parts > 4) return "SMS must be no more than 4 parts.";
      if (hasExternalSmsLink(text)) return "SMS links must point to ChooLink.";
    }
    if (channels.includes("PUSH")) {
      if (!content.push.title?.trim() || (content.push.title?.length ?? 0) > 65)
        return "Push title is required and must be 65 characters or fewer.";
      if (!content.push.body?.trim() || (content.push.body?.length ?? 0) > 240)
        return "Push message is required and must be 240 characters or fewer.";
      if (content.push.url && !ownPath(content.push.url))
        return "Use a ChooLink page path for the push link.";
    }
    return null;
  }

  async function enterReview() {
    setFormError(null);
    if (!validAudience()) {
      setFormError(
        "Choose at least one audience and select at least one person or store for each specific group.",
      );
      return;
    }
    const invalid = validateMessage();
    if (invalid) {
      setFormError(invalid);
      return;
    }
    if (!idempotencyKey.current) idempotencyKey.current = makeIdempotencyKey();
    setPreview(null);
    setPreviewError(null);
    setReviewed(false);
    setTypedCount("");
    setStep(2);
    previewRequest.mutate();
  }

  async function sendMessage() {
    if (
      !preview ||
      !reviewed ||
      (preview.people > 100 && typedCount !== String(preview.people)) ||
      preview.blockers.length > 0 ||
      !preview.canSend ||
      !idempotencyKey.current ||
      sendLock.current
    )
      return;
    sendLock.current = true;
    setSending(true);
    setFormError(null);
    setSendRetry(null);
    try {
      const expectedRecipients = Object.fromEntries(
        channels.map((channel) => [channel, preview.channels[channel]?.people]),
      );
      if (channels.some((channel) => typeof preview.channels[channel]?.people !== "number")) {
        setFormError(
          "The preview did not return recipient counts for every selected channel. Refresh the preview before sending.",
        );
        return;
      }
      const response = await api.post<{ id: string; replay?: boolean }>("admin/messages", {
        body: {
          kind,
          channels,
          audience: selectedAudience,
          ...Object.fromEntries(
            channels.map((channel) => [channelKey(channel), contentForChannel(channel, content)]),
          ),
          idempotencyKey: idempotencyKey.current,
          expectedRecipients,
        },
      });
      router.push(`/admin/messages/${response.data.id}` as Route);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && error.key === "audience_changed") {
        setFormError(
          "The audience changed since you previewed it. Review the refreshed numbers and confirm again.",
        );
        setReviewed(false);
        setTypedCount("");
        previewRequest.mutate();
      } else if (
        error instanceof ApiError &&
        error.status === 409 &&
        error.key === "duplicate_message"
      ) {
        setFormError("You already sent this message. Open the message list to find it.");
      } else if (
        error instanceof ApiError &&
        error.status === 422 &&
        error.key === "message_blocked"
      ) {
        const blockers = error.details.map((detail) => detail.message);
        setFormError(blockers.length > 0 ? blockers.join(" ") : error.message);
      } else {
        const fieldErrors = error instanceof ApiError ? error.details : [];
        setFormError(
          fieldErrors.length > 0
            ? `${errorMessage(error)} ${fieldErrors.map((item) => `${item.field ? `${item.field}: ` : ""}${item.message}`).join(" ")}`
            : errorMessage(error),
        );
        setSendRetry(
          error instanceof ApiError && error.status === 429
            ? (error.retryAfterSeconds ?? null)
            : null,
        );
      }
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }

  useEffect(() => {
    if (step !== 2 || idempotencyKey.current) return;
    idempotencyKey.current = makeIdempotencyKey();
  }, [step]);

  const sms = smsMeasure(content.sms.text ?? "");
  const sendBlocked =
    !preview ||
    previewRequest.isPending ||
    preview.people === 0 ||
    !preview.canSend ||
    preview.blockers.length > 0 ||
    channels.some((channel) => typeof preview.channels[channel]?.people !== "number") ||
    !reviewed ||
    (preview.people > 100 && typedCount !== String(preview.people));
  const steps = ["Audience", "Message", "Review"];

  return (
    <AdminPage
      title="New message"
      description="Choose who to contact, prepare the content, then confirm the recipient counts before sending."
      actions={
        <Button variant="outline" onClick={() => router.push("/admin/messages" as Route)}>
          <ChevronLeft size={18} aria-hidden /> Messages
        </Button>
      }
    >
      <ol aria-label="Message steps" className="grid grid-cols-3 gap-2">
        {steps.map((name, index) => (
          <li
            key={name}
            aria-current={step === index ? "step" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-2 rounded-lg px-3 text-[13px] font-semibold sm:text-[15px]",
              step === index
                ? "bg-navy text-white"
                : step > index
                  ? "bg-success-50 text-success"
                  : "bg-navy-50 text-ink-muted",
            )}
          >
            {step > index ? <Check size={17} aria-hidden /> : <span>{index + 1}.</span>}
            {name}
          </li>
        ))}
      </ol>
      {formError ? (
        <div className="flex flex-col gap-2">
          <FormAlert>{formError}</FormAlert>
          {formError.includes("already sent") ? (
            <Link href={"/admin/messages" as Route} className="font-semibold text-navy underline">
              View the message list
            </Link>
          ) : null}
        </div>
      ) : null}

      {step === 0 ? (
        <div className="flex flex-col gap-4">
          <p className="text-[14px] text-ink-muted">
            Select one or more groups. Hand-picked audiences are limited to 500 people or stores.
          </p>
          <div className="grid gap-3 lg:grid-cols-3">
            {GROUPS.map(({ type, label }) => (
              <AudienceCard
                key={type}
                type={type}
                label={label}
                audience={audience[type]}
                update={(change) => updateAudience(type, change)}
                totalSelected={totalSelected}
              />
            ))}
          </div>
          <div className="flex justify-end">
            <Button
              onClick={() => {
                if (!validAudience())
                  setFormError(
                    "Choose at least one audience and select people or stores for each specific group.",
                  );
                else {
                  setFormError(null);
                  setStep(1);
                }
              }}
            >
              Continue to message <ChevronRight size={18} aria-hidden />
            </Button>
          </div>
        </div>
      ) : null}

      {step === 1 ? (
        <div className="flex flex-col gap-5">
          <Card className="flex flex-col gap-3 p-4">
            <h2 className="text-[18px] font-bold text-navy">Kind</h2>
            <label className="flex items-start gap-3 rounded-lg border border-line p-3">
              <input
                type="radio"
                name="message-kind"
                checked={kind === "SERVICE"}
                onChange={() => {
                  setKind("SERVICE");
                  resetIdempotency();
                }}
                className="mt-1 size-4 accent-navy"
              />
              <span>
                <strong className="block text-ink">Service message</strong>
                <span className="text-[13px] leading-5 text-ink-muted">
                  Account, policy and platform notices. It ignores promotional opt-outs.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 rounded-lg border border-line p-3">
              <input
                type="radio"
                name="message-kind"
                checked={kind === "PROMOTIONAL"}
                onChange={() => {
                  setKind("PROMOTIONAL");
                  resetIdempotency();
                }}
                className="mt-1 size-4 accent-navy"
              />
              <span>
                <strong className="block text-ink">Promotional</strong>
                <span className="text-[13px] leading-5 text-ink-muted">
                  Offers and news. People who opted out are skipped; email includes an unsubscribe
                  link.
                </span>
              </span>
            </label>
          </Card>
          <Card className="flex flex-col gap-3 p-4">
            <h2 className="text-[18px] font-bold text-navy">Channels</h2>
            <div className="grid gap-2 sm:grid-cols-3">
              {CHANNELS.map(({ type, label, Icon }) => (
                <label
                  key={type}
                  className="flex min-h-12 items-center gap-3 rounded-lg border border-line px-3"
                >
                  <input
                    type="checkbox"
                    checked={channels.includes(type)}
                    onChange={() => toggleChannel(type)}
                    className="size-4 accent-navy"
                  />
                  <Icon size={18} aria-hidden className="text-navy" />
                  <span className="font-semibold text-ink">{label}</span>
                </label>
              ))}
            </div>
            {kind === "PROMOTIONAL" && channels.includes("SMS") && !allowPromoSms ? (
              <FormAlert tone="info">
                Promotional SMS requires the platform setting “messages.allow_promotional_sms”. The
                audience preview will show any server blocker.
              </FormAlert>
            ) : null}
            {channels.includes("EMAIL") ? (
              <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
                <h3 className="font-bold text-navy">Email</h3>
                <FormField label="Subject">
                  {(control) => (
                    <Input
                      {...control}
                      maxLength={150}
                      minLength={3}
                      value={content.email.subject ?? ""}
                      onChange={(event) => updateContent("email", { subject: event.target.value })}
                    />
                  )}
                </FormField>
                <FormField label="Message" help="Plain text. A blank line starts a new paragraph.">
                  {(control) => (
                    <Textarea
                      {...control}
                      rows={7}
                      maxLength={5000}
                      minLength={5}
                      value={content.email.body ?? ""}
                      onChange={(event) => updateContent("email", { body: event.target.value })}
                    />
                  )}
                </FormField>
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Button label" hint="Optional">
                    {(control) => (
                      <Input
                        {...control}
                        maxLength={40}
                        value={content.email.actionLabel ?? ""}
                        onChange={(event) =>
                          updateContent("email", { actionLabel: event.target.value })
                        }
                      />
                    )}
                  </FormField>
                  <FormField
                    label="Button page path"
                    hint="Optional"
                    help="Use a ChooLink page path, such as /orders."
                  >
                    {(control) => (
                      <Input
                        {...control}
                        placeholder="/orders"
                        value={content.email.actionUrl ?? ""}
                        onChange={(event) =>
                          updateContent("email", { actionUrl: event.target.value })
                        }
                      />
                    )}
                  </FormField>
                </div>
                <div>
                  <p className="mb-2 text-[13px] font-semibold text-ink-muted">
                    Live email preview
                  </p>
                  <EmailPreview email={content.email} />
                </div>
              </section>
            ) : null}
            {channels.includes("SMS") ? (
              <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
                <h3 className="font-bold text-navy">SMS</h3>
                <FormField
                  label="Text"
                  help="No web addresses except ChooLink links. Maximum 4 parts."
                >
                  {(control) => (
                    <Textarea
                      {...control}
                      rows={5}
                      value={content.sms.text ?? ""}
                      onChange={(event) => updateContent("sms", { text: event.target.value })}
                    />
                  )}
                </FormField>
                <p
                  aria-live="polite"
                  className={cn(
                    "text-[13px] font-semibold",
                    sms.parts > 4 ? "text-danger" : "text-ink-muted",
                  )}
                >
                  {sms.count} characters, {sms.parts} {sms.parts === 1 ? "part" : "parts"} (
                  {sms.encoding})
                </p>
                <Card className="bg-navy-50 p-4 text-[14px] leading-5 whitespace-pre-wrap">
                  {content.sms.text || "SMS preview"}
                </Card>
              </section>
            ) : null}
            {channels.includes("PUSH") ? (
              <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
                <h3 className="font-bold text-navy">Push</h3>
                <FormField label="Title">
                  {(control) => (
                    <Input
                      {...control}
                      maxLength={65}
                      value={content.push.title ?? ""}
                      onChange={(event) => updateContent("push", { title: event.target.value })}
                    />
                  )}
                </FormField>
                <FormField label="Message">
                  {(control) => (
                    <Textarea
                      {...control}
                      rows={3}
                      maxLength={240}
                      value={content.push.body ?? ""}
                      onChange={(event) => updateContent("push", { body: event.target.value })}
                    />
                  )}
                </FormField>
                <FormField label="Page path" help='A ChooLink path. Defaults to "/".'>
                  {(control) => (
                    <Input
                      {...control}
                      value={content.push.url ?? "/"}
                      onChange={(event) => updateContent("push", { url: event.target.value })}
                    />
                  )}
                </FormField>
                <p className="text-[13px] leading-5 text-ink-muted">
                  Everyone gets it in the app; phone notifications go to people who enabled them.
                </p>
                <Card className="bg-navy-50 p-4">
                  <p className="font-bold text-navy">
                    {content.push.title || "Notification title"}
                  </p>
                  <p className="mt-1 text-[14px] leading-5 text-ink">
                    {content.push.body || "Your notification preview"}
                  </p>
                </Card>
              </section>
            ) : null}
            {channels.length === 0 ? <FormAlert>Choose at least one channel.</FormAlert> : null}
          </Card>
          <Card className="flex flex-col gap-3 p-4">
            <div>
              <h2 className="text-[18px] font-bold text-navy">Send a test</h2>
              <p className="mt-1 text-[13px] leading-5 text-ink-muted">
                Tests go only to your own contacts and are rate-limited.
              </p>
            </div>
            {testError ? (
              <div>
                <FormAlert>{testError}</FormAlert>
                {testRetry !== null ? (
                  <p className="mt-1 text-[13px] text-ink-muted">
                    Try again in {testRetry} seconds.
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <NetworkButton
                disabled={channels.length === 0}
                loading={testRequest.isPending}
                onClick={() => {
                  setTestResult(null);
                  setTestError(null);
                  testRequest.mutate();
                }}
              >
                Send me a test
              </NetworkButton>
              {testResult ? (
                <ul className="flex flex-col gap-1 text-[13px]">
                  {channels.map((channel) => {
                    const result = testResult[channel];
                    return (
                      <li key={channel}>
                        {channel}:{" "}
                        {result?.ok
                          ? `Sent to ${result.to ?? `${result.devices ?? 0} device(s)`}`
                          : (result?.error ?? "No delivery result was returned.")}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          </Card>
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="outline" onClick={() => setStep(0)}>
              <ChevronLeft size={18} aria-hidden /> Audience
            </Button>
            <Button
              onClick={() => {
                const invalid = validateMessage();
                if (invalid) setFormError(invalid);
                else void enterReview();
              }}
            >
              Review recipients <ChevronRight size={18} aria-hidden />
            </Button>
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="flex flex-col gap-4">
          {previewRequest.isPending ? <Skeleton className="h-40 w-full" /> : null}
          {previewError ? (
            <div className="flex flex-col gap-2">
              <FormAlert>{previewError}</FormAlert>
              {previewRequest.error instanceof ApiError && previewRequest.error.status === 429 ? (
                <p className="text-[13px] text-ink-muted">
                  Try again in {previewRequest.error.retryAfterSeconds ?? "a short while"} seconds.
                </p>
              ) : null}
              <Button variant="outline" onClick={() => previewRequest.mutate()}>
                Retry preview
              </Button>
            </div>
          ) : null}
          {preview && !previewRequest.isPending ? (
            <>
              {preview.people === 0 ? (
                <EmptyState
                  title="Nobody active to send to"
                  description="Change the audience selection to continue."
                />
              ) : null}
              <Card className="flex flex-col gap-3 p-4">
                <h2 className="text-[18px] font-bold text-navy">Recipient summary</h2>
                <p className="text-[16px] leading-6 text-ink">
                  This will reach <strong>{preview.people.toLocaleString()} people</strong>
                  {selectedAudience
                    .map(
                      (entry) =>
                        ` (${entry.type === "ADMIN" ? "Administrators" : entry.type === "VENDOR" ? "Vendors" : "Customers"} ${preview.byGroup[entry.type] ?? 0})`,
                    )
                    .join("")}
                  .
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {channels.map((channel) => {
                    const info = preview.channels[channel];
                    return (
                      <Card key={channel} className="flex flex-col gap-2 bg-navy-50 p-3">
                        <p className="font-bold text-navy">
                          {channel}: {info?.people ?? 0}
                        </p>
                        {channel === "PUSH" ? (
                          <p className="text-[12px] leading-4 text-ink-muted">
                            {preview.pushDevices} have phone notifications on
                          </p>
                        ) : null}
                        {info?.skipped.length ? (
                          <details className="text-[13px]">
                            <summary className="min-h-9 cursor-pointer font-semibold text-navy">
                              Skipped recipients
                            </summary>
                            <ul className="flex flex-col gap-1">
                              {info.skipped.map((skip) => (
                                <li key={skip.reason}>
                                  {skip.count} {skip.label}
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : null}
                      </Card>
                    );
                  })}
                </div>
              </Card>
              {preview.warnings.map((warning, index) => (
                <Card
                  key={`${warning.code}-${index}`}
                  className="border-warning/30 bg-warning-50 p-3 text-[14px] leading-5 text-warning"
                >
                  {warning.message}
                </Card>
              ))}
              {preview.blockers.length ? (
                <Card className="flex flex-col gap-2 border-danger/30 bg-danger-50 p-4">
                  <h2 className="font-bold text-danger">Sending is blocked</h2>
                  {preview.blockers.map((blocker) => (
                    <p key={blocker.code} className="text-[14px] leading-5 text-danger">
                      {blocker.message}
                    </p>
                  ))}
                </Card>
              ) : null}
              {preview.problems.length ? (
                <Card className="flex flex-col gap-2 p-4">
                  <h2 className="font-bold text-navy">Selected recipients who cannot be reached</h2>
                  <ul className="flex flex-col gap-1">
                    {preview.problems.map((problem, index) => (
                      <li
                        key={`${problem.type}-${problem.name}-${index}`}
                        className="text-[14px] text-ink"
                      >
                        {problem.name}: {problem.reason}
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}
              <Card className="flex flex-col gap-3 p-4">
                <h2 className="text-[18px] font-bold text-navy">Message preview</h2>
                <PreviewContent channels={channels} content={content} />
              </Card>
              <Card className="flex flex-col gap-3 p-4">
                <label className="flex min-h-11 items-start gap-3 text-[15px] leading-5 font-semibold text-ink">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(event) => setReviewed(event.target.checked)}
                    className="mt-1 size-4 accent-navy"
                  />
                  I have checked the message and who it goes to
                </label>
                {preview.people > 100 ? (
                  <FormField label={`Type ${preview.people} to confirm the recipient count`}>
                    {(control) => (
                      <Input
                        {...control}
                        inputMode="numeric"
                        value={typedCount}
                        onChange={(event) => setTypedCount(event.target.value)}
                      />
                    )}
                  </FormField>
                ) : null}
                {formError &&
                formError !==
                  "The audience changed since you previewed it. Review the refreshed numbers and confirm again." ? (
                  <div className="flex flex-col gap-1">
                    <FormAlert>{formError}</FormAlert>
                    {sendRetry !== null ? (
                      <p className="text-[13px] text-ink-muted">
                        Try again in {sendRetry} seconds.
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <div className="flex flex-wrap justify-between gap-2">
                  <Button variant="outline" onClick={() => setStep(1)}>
                    Back to message
                  </Button>
                  <NetworkButton
                    disabled={sendBlocked || sending}
                    loading={sending}
                    loadingLabel="Sending…"
                    onClick={() => void sendMessage()}
                  >
                    Send message
                  </NetworkButton>
                </div>
              </Card>
            </>
          ) : null}
        </div>
      ) : null}
    </AdminPage>
  );
}
