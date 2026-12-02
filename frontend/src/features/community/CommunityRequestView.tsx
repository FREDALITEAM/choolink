"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Clock3, Flag } from "lucide-react";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { FoodImage } from "@/components/shared/FoodImage";
import { Price } from "@/components/shared/Price";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { Cloche } from "@/components/ui/Cloche";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { RadioCardGroup } from "@/components/ui/RadioCardGroup";
import { Sheet } from "@/components/ui/Sheet";
import { Textarea } from "@/components/ui/Textarea";
import { useMe } from "@/features/auth/hooks";
import { rememberPayingFor } from "@/features/payForMe/payingFor";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { CommunityRequestDto, ReportReason } from "@/lib/api/types/community";
import { formatGhs } from "@/lib/format/money";
import { parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { useCommunityRequest, useContribute, useOwnedCommunityOrder, useReport } from "./hooks";
import { CommunityOrderEditor } from "./CommunityOrderEditor";
import { CommunityRemoveDialog } from "./CommunityLimitActions";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ContributeSheet({
  request,
  open,
  onOpenChange,
  onReserved,
}: {
  request: CommunityRequestDto;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onReserved: () => void;
}) {
  const me = useMe();
  const contribute = useContribute(request.id);
  const [name, setName] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<{ email?: string; phone?: string; consent?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  async function submit() {
    const next: typeof errors = {};
    const parsed = parseGhanaPhone(phone);
    if (phone.trim() && !parsed.ok) next.phone = phoneProblemMessage(parsed.problem);
    if (email.trim() && !EMAIL.test(email.trim()))
      next.email = "Enter a valid email address, or leave it empty.";
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0 || contribute.isPending) return;
    try {
      const payment = await contribute.mutateAsync({
        name: anonymous ? null : name.trim() || null,
        anonymous,
        email: email.trim() || null,
        phone: parsed.ok ? parsed.e164 : null,
        contactConsent: consent && Boolean(email.trim() || parsed.ok),
        message: message.trim() || null,
      });
      if (!payment.authorizationUrl) {
        setFormError("We couldn't open the payment page. Please try again.");
        return;
      }
      rememberPayingFor({
        reference: payment.reference,
        name: request.displayName,
        kind: "COMMUNITY",
      });
      setLeaving(true);
      window.location.assign(payment.authorizationUrl);
    } catch (error) {
      if (error instanceof ApiError && error.key === "community_request_reserved") {
        onOpenChange(false);
        onReserved();
        return;
      }
      setFormError(errorMessage(error));
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Pay for this meal"
      description={`You pay the whole ${formatGhs(request.remainingGhs)} to ${request.vendor.name} through Paystack.`}
      footer={
        leaving ? (
          <Cloche label="Taking you to Paystack…" />
        ) : (
          <NetworkButton
            size="lg"
            fullWidth
            onClick={submit}
            loading={contribute.isPending}
            loadingLabel="Opening Paystack…"
          >
            Pay {formatGhs(request.remainingGhs)}
          </NetworkButton>
        )
      }
    >
      <div className="flex flex-col gap-3 py-1">
        {me.data ? (
          <p className="text-[15px] text-ink-muted">
            Paying as {me.data.firstName}. Everything below is optional.
          </p>
        ) : (
          <p className="text-[15px] text-ink-muted">
            No account needed. Everything below is optional.
          </p>
        )}
        <Checkbox
          checked={anonymous}
          onCheckedChange={setAnonymous}
          description="Your name is not shown to the person or anyone else."
        >
          Pay anonymously
        </Checkbox>
        {anonymous ? null : (
          <FormField label="Your name" hint="(optional)">
            {(c) => (
              <Input
                {...c}
                value={name}
                maxLength={80}
                autoComplete="name"
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </FormField>
        )}
        <FormField label="A message for them" hint="(optional)">
          {(c) => (
            <Textarea
              {...c}
              rows={2}
              maxLength={200}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Enjoy your meal!"
            />
          )}
        </FormField>
        <FormField label="Email" hint="(optional)" help="For your receipt." error={errors.email}>
          {(c) => (
            <Input
              {...c}
              type="email"
              value={email}
              autoComplete="email"
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </FormField>
        <FormField
          label="Phone"
          hint="(optional)"
          help="Used to reach you if the payment has to be refunded."
          error={errors.phone}
        >
          {(c) => <PhoneInput {...c} value={phone} onChange={(e) => setPhone(e.target.value)} />}
        </FormField>
        <Checkbox
          checked={consent}
          onCheckedChange={setConsent}
          description="Only for one thank-you message from the person you helped, by SMS or email. We never show them your number or address."
        >
          Let them thank me
        </Checkbox>
        {formError ? <FormAlert>{formError}</FormAlert> : null}
      </div>
    </Sheet>
  );
}

const REASONS: { value: ReportReason; label: string; description: string }[] = [
  { value: "SPAM", label: "Spam", description: "Repeated, fake or advertising" },
  {
    value: "FRAUD",
    label: "Looks like a scam",
    description: "Trying to trick people out of money",
  },
  { value: "OFFENSIVE", label: "Offensive", description: "Hateful, rude or inappropriate" },
  { value: "OTHER", label: "Something else", description: "Tell us below" },
];

function ReportSheet({
  request,
  open,
  onOpenChange,
}: {
  request: CommunityRequestDto;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const report = useReport(request.id);
  const [reason, setReason] = useState<ReportReason>("SPAM");
  const [details, setDetails] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  async function submit() {
    setFormError(null);
    try {
      const result = await report.mutateAsync({ reason, details: details.trim() || null });
      toast.success(
        result.hidden
          ? "Thank you. The request is hidden while ChooLink checks it."
          : "Thank you. We will look into it.",
      );
      onOpenChange(false);
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Report this request"
      description="Reports are private. Enough reports hide a request until ChooLink reviews it."
      footer={
        <NetworkButton
          variant="danger"
          size="lg"
          fullWidth
          onClick={submit}
          loading={report.isPending}
          loadingLabel="Sending…"
        >
          Send report
        </NetworkButton>
      }
    >
      <div className="flex flex-col gap-3 py-1">
        <RadioCardGroup
          label="Reason"
          value={reason}
          onValueChange={(v) => setReason(v as ReportReason)}
          options={REASONS}
        />
        <FormField label="Details" hint="(optional)">
          {(c) => (
            <Textarea
              {...c}
              rows={3}
              maxLength={500}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          )}
        </FormField>
        {formError ? <FormAlert>{formError}</FormAlert> : null}
      </div>
    </Sheet>
  );
}

export function CommunityRequestView({
  id,
  initial,
}: {
  id: string;
  initial: CommunityRequestDto;
}) {
  const pathname = usePathname();
  const me = useMe();
  const query = useCommunityRequest(id, initial);
  const ownedOrder = useOwnedCommunityOrder(id, Boolean(me.data));
  const [payOpen, setPayOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reserved, setReserved] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);

  if (query.isError && query.error instanceof ApiError && query.error.status === 404) {
    return (
      <EmptyState
        headingLevel={1}
        title="This request is no longer available"
        description="It may have been covered, closed or hidden after reports."
        action={
          <Button asChild>
            <Link href={"/community" as Route}>Back to the community</Link>
          </Button>
        }
      />
    );
  }

  const r = query.data ?? initial;
  const open = r.status === "OPEN";
  const busy = open && (r.someoneIsPaying || reserved);
  const ownerOrder = ownedOrder.data;
  const isOwner = Boolean(ownerOrder);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <Link
        href={"/community" as Route}
        className="w-fit text-[15px] font-semibold text-navy hover:underline"
      >
        ← Community
      </Link>
      <Card className="overflow-hidden">
        <div className="relative aspect-[4/3] bg-navy-50">
          <FoodImage src={r.imageUrl} sizes="(min-width: 768px) 576px, 100vw" priority />
        </div>
        <div className="flex flex-col gap-3 p-4">
          <p className="text-[13px] leading-[18px] font-semibold text-ink-muted">
            {r.displayName ?? "Someone"} is asking for
          </p>
          <h1 className="text-[22px] leading-7 font-bold text-navy">{r.mealSummary}</h1>
          <p className="text-[15px] text-ink-muted">
            {r.vendor.name} · {r.vendor.area}, {r.vendor.town} ·{" "}
            {r.fulfilment === "PICKUP" ? "Pickup" : "Delivery"}
          </p>
          {r.story ? (
            <blockquote className="rounded-lg border-l-4 border-gold bg-gold-100 px-3 py-2 text-[15px] leading-[22px] text-ink">
              &ldquo;{r.story}&rdquo;
            </blockquote>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Price value={r.remainingGhs} size="detail" />
            {open ? (
              <CountdownPill
                until={r.expiresAt}
                purpose="left on this request"
                onExpire={() => void query.refetch()}
              />
            ) : null}
          </div>
        </div>
      </Card>

      {r.status === "FUNDED" ? (
        <Card className="flex items-center gap-3 p-4">
          <CheckCircle2
            size={28}
            strokeWidth={1.75}
            aria-hidden
            className="shrink-0 text-success"
          />
          <p className="text-[15px] font-semibold text-navy">
            This meal has been covered. Thank you, community!
          </p>
        </Card>
      ) : null}
      {r.status === "EXPIRED" || r.status === "CLOSED" || r.status === "CANCELLED" ? (
        <Card className="flex items-center gap-3 p-4">
          <Clock3 size={28} strokeWidth={1.75} aria-hidden className="shrink-0 text-ink-muted" />
          <p className="text-[15px] text-ink">This request is closed. Nothing more can be paid.</p>
        </Card>
      ) : null}

      {open ? (
        <div className="flex flex-col gap-2">
          {isOwner ? (
            <Card className="flex flex-col gap-3 border-gold/30 bg-gold-100/50 p-4">
              <p className="text-[14px] leading-5 text-ink">
                This is your community request. You can&apos;t pay for your own request.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setEditOpen(true)}>
                  Edit request
                </Button>
                <Button
                  variant="ghost"
                  className="text-danger"
                  onClick={() => setRemoveOpen(true)}
                >
                  Remove request
                </Button>
              </div>
            </Card>
          ) : me.isPending || (me.data && ownedOrder.isPending) ? (
            <FormAlert tone="info">Checking request ownership…</FormAlert>
          ) : me.isError ? (
            <FormAlert>
              We couldn&apos;t verify your sign-in, so payment is temporarily unavailable.
              <Button
                className="mt-2"
                size="sm"
                variant="outline"
                onClick={() => void me.refetch()}
              >
                Try again
              </Button>
            </FormAlert>
          ) : me.data && ownedOrder.isError ? (
            <FormAlert>
              We couldn&apos;t check whether this request is yours, so payment is temporarily
              unavailable.
              <Button
                className="mt-2"
                size="sm"
                variant="outline"
                onClick={() => void ownedOrder.refetch()}
              >
                Try again
              </Button>
            </FormAlert>
          ) : (
            <>
              {busy ? (
                <FormAlert tone="info">
                  Someone is paying for this right now. Check back in a few minutes.
                </FormAlert>
              ) : null}
              <Button size="lg" fullWidth disabled={busy} onClick={() => setPayOpen(true)}>
                Pay for this meal · {formatGhs(r.remainingGhs)}
              </Button>
              <p className="text-center text-[13px] leading-[18px] text-ink-muted">
                One person pays for the whole meal. If the vendor can&apos;t serve it, you are refunded.
              </p>
            </>
          )}
        </div>
      ) : null}

      {!isOwner ? (
        <div className="flex justify-center">
          {me.data ? (
            <Button variant="ghost" onClick={() => setReportOpen(true)}>
              <Flag size={18} strokeWidth={1.75} aria-hidden />
              Report this request
            </Button>
          ) : (
            <Button asChild variant="ghost">
              <Link href={`/login?next=${encodeURIComponent(pathname)}` as Route}>
                <Flag size={18} strokeWidth={1.75} aria-hidden />
                Sign in to report
              </Link>
            </Button>
          )}
        </div>
      ) : null}

      <ContributeSheet
        request={r}
        open={payOpen}
        onOpenChange={setPayOpen}
        onReserved={() => {
          setReserved(true);
          void query.refetch();
        }}
      />
      {me.data && !isOwner ? (
        <ReportSheet request={r} open={reportOpen} onOpenChange={setReportOpen} />
      ) : null}
      {ownerOrder && open ? (
        <>
          {editOpen ? (
            <CommunityOrderEditor
              order={ownerOrder}
              open
              onOpenChange={(nextOpen) => setEditOpen(nextOpen)}
              onRemovePost={() => {
                setEditOpen(false);
                setRemoveOpen(true);
              }}
            />
          ) : null}
          <CommunityRemoveDialog
            orderId={ownerOrder.id}
            communityId={ownerOrder.community?.id}
            open={removeOpen}
            onOpenChange={setRemoveOpen}
          />
        </>
      ) : null}
    </div>
  );
}
