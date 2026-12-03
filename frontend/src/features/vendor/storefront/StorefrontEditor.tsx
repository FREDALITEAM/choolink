"use client";

import { useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import {
  Bike,
  Check,
  Clock,
  Eye,
  ImageIcon,
  Lock,
  Power,
  ShoppingBag,
  Store,
  Truck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Select } from "@/components/ui/Select";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import type { StorefrontDto } from "@/lib/api/types/marketplace";
import type { PrivateVendorDto } from "@/lib/api/types/vendor";
import { useConfig } from "@/lib/config/ConfigProvider";
import { shortTime } from "@/lib/format/hours";
import { formatPhone, parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { cn } from "@/lib/utils";
import { StorefrontView } from "@/features/marketplace/StorefrontView";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { AvailabilityControls } from "../StoreStatusControl";
import { storeLabel, type StoreLabel } from "../storeLabel";
import { useVendor } from "../VendorContext";
import { useMeals, useMyVendor, useUpdateProfile } from "../hooks";
import { BrandImages } from "./BrandImages";
import { HoursEditor } from "./HoursEditor";
import { ZonesSection } from "./ZonesSection";

type Tone = StoreLabel["tone"] | "info";

const SECTIONS = [
  { id: "availability", label: "Availability", icon: Power },
  { id: "images", label: "Images", icon: ImageIcon },
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "service", label: "Service", icon: ShoppingBag },
  { id: "hours", label: "Opening hours", icon: Clock },
  { id: "zones", label: "Delivery zones", icon: Truck },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];
const ICONS = Object.fromEntries(SECTIONS.map((s) => [s.id, s.icon])) as Record<
  SectionId,
  LucideIcon
>;

const DOT: Record<Tone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  neutral: "bg-ink-muted",
};

/** One titled card of the editor, with an icon, an optional status and the owner-only lock for staff. */
function Section({
  id,
  title,
  description,
  status,
  ownerOnly,
  readOnly,
  children,
}: {
  id: SectionId;
  title: string;
  description?: string;
  status?: { text: string; tone: Tone };
  ownerOnly?: boolean;
  readOnly?: boolean;
  children: ReactNode;
}) {
  const Icon = ICONS[id];
  const locked = Boolean(readOnly && ownerOnly);
  return (
    <Card
      id={id}
      className="flex scroll-mt-32 flex-col gap-5 border-line p-4 md:scroll-mt-36 md:p-6"
      aria-labelledby={`${id}-title`}
      role="region"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-navy-50 text-navy">
          <Icon size={22} strokeWidth={1.75} aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`${id}-title`} className="text-[18px] leading-6 font-bold text-navy">
              {title}
            </h2>
            {status ? (
              <Badge tone={status.tone} className="normal-case">
                {status.text}
              </Badge>
            ) : null}
          </div>
          {description ? (
            <p className="text-[14px] leading-[21px] text-ink-muted">{description}</p>
          ) : null}
          {locked ? (
            <p className="flex items-center gap-1.5 text-[13px] leading-[18px] font-semibold text-ink-muted">
              <Lock size={14} strokeWidth={1.75} aria-hidden />
              Only the owner can change this.
            </p>
          ) : null}
        </div>
      </div>
      {locked ? (
        <fieldset disabled className="flex min-w-0 flex-col gap-4">
          {children}
        </fieldset>
      ) : (
        children
      )}
    </Card>
  );
}

/** A labelled group of fields inside a section. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4">
      <legend className="mb-3 text-[12px] font-bold tracking-[0.1em] text-ink-muted uppercase">
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

/* ------------------------------------------------------------------ at a glance */

function todayHours(vendor: PrivateVendorDto, now: number | null): string {
  if (vendor.hours.length === 0) return "No hours set";
  if (now === null) return "";
  const day = new Date(now).getUTCDay(); // Ghana time is UTC all year
  const ranges = vendor.hours.filter((h) => h.dayOfWeek === day);
  if (ranges.length === 0) return "Closed today";
  return `Today ${ranges.map((r) => `${shortTime(r.opensAt)}–${shortTime(r.closesAt)}`).join(", ")}`;
}

function Glance({ vendor }: { vendor: PrivateVendorDto }) {
  const now = useNowMinute();
  const status = storeLabel(vendor, now);
  const openDays = new Set(vendor.hours.map((h) => h.dayOfWeek)).size;
  const zones = vendor.deliveryZones.filter((z) => z.isActive).length;
  const service = [vendor.pickupEnabled && "Pickup", vendor.deliveryEnabled && "Delivery"]
    .filter(Boolean)
    .join(" · ");
  const tiles: { href: SectionId; label: string; value: string; detail: string; tone?: Tone }[] = [
    {
      href: "availability",
      label: "Store",
      value: status.text,
      detail: vendor.acceptingOrders ? "Taking orders" : "New orders paused",
      tone: status.tone,
    },
    {
      href: "service",
      label: "Service",
      value: service || "Not set",
      detail: `About ${vendor.avgPrepMinutes} min to prepare`,
    },
    {
      href: "hours",
      label: "Hours",
      value: todayHours(vendor, now),
      detail: openDays
        ? `Open ${openDays} ${openDays === 1 ? "day" : "days"} a week`
        : "Set your week",
    },
    {
      href: "zones",
      label: "Delivery",
      value: vendor.deliveryEnabled ? `${zones} ${zones === 1 ? "zone" : "zones"}` : "Delivery off",
      detail: vendor.deliveryEnabled ? "Where you deliver" : "Pickup only",
    },
  ];
  return (
    <ul aria-label="Your store at a glance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <li key={t.href}>
          <a
            href={`#${t.href}`}
            className="flex h-full flex-col gap-1 rounded-xl border border-line bg-white p-3 shadow-card transition-colors hover:border-navy/30 hover:bg-navy-50/50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none md:p-4"
          >
            <span className="text-[12px] font-bold tracking-[0.08em] text-ink-muted uppercase">
              {t.label}
            </span>
            <span className="flex items-center gap-1.5 text-[15px] leading-5 font-bold text-navy">
              {t.tone ? (
                <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[t.tone])} />
              ) : null}
              <span className="line-clamp-2">{t.value}</span>
            </span>
            <span className="text-[12px] leading-4 text-ink-muted">{t.detail}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Jump links to each section; sticks under the workspace header while scrolling. */
function SectionNav() {
  return (
    <nav
      aria-label="Storefront sections"
      className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-4 border-b border-line bg-canvas/95 px-4 py-2 backdrop-blur-sm md:top-16 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8"
    >
      <ul className="flex [scrollbar-width:none] gap-2 overflow-x-auto">
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <li key={id} className="shrink-0">
            <a
              href={`#${id}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[13px] font-semibold text-navy transition-colors hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
            >
              <Icon size={15} strokeWidth={1.75} aria-hidden />
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* ------------------------------------------------------------------ profile and service */

const schema = z.object({
  name: z.string().trim().min(2, "Enter your store name (at least 2 characters).").max(100),
  description: z.string().max(1000),
  phone: z
    .string()
    .refine((v) => parseGhanaPhone(v).ok, { message: "Enter a Ghana phone number." }),
  email: z.union([z.literal(""), z.email("Enter a valid email or leave it empty.")]),
  region: z.string().min(1, "Choose your region."),
  town: z.string().trim().min(2, "Enter your town.").max(80),
  area: z.string().trim().min(2, "Enter your area.").max(100),
  landmark: z.string().max(150),
  digitalAddress: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || /^[A-Za-z]{2}-?\d{3,4}-?\d{3,5}$/.test(v),
      "Use a GhanaPostGPS address such as GA-184-5432.",
    ),
  pickupEnabled: z.boolean(),
  deliveryEnabled: z.boolean(),
  pickupInstructions: z.string().max(500),
  avgPrepMinutes: z
    .string()
    .refine(
      (v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 240,
      "Enter 1 to 240 minutes.",
    ),
});
type Form = z.infer<typeof schema>;
const FIELDS = [
  "name",
  "description",
  "phone",
  "email",
  "region",
  "town",
  "area",
  "landmark",
  "digitalAddress",
  "pickupEnabled",
  "pickupInstructions",
  "avgPrepMinutes",
] as const;
const PREP_PRESETS = [10, 20, 30, 45, 60];

const toForm = (v: PrivateVendorDto): Form => ({
  name: v.name,
  description: v.description ?? "",
  phone: formatPhone(v.phone),
  email: v.email ?? "",
  region: v.location.region,
  town: v.location.town,
  area: v.location.area,
  landmark: v.location.landmark ?? "",
  digitalAddress: v.location.digitalAddress ?? "",
  pickupEnabled: v.pickupEnabled,
  deliveryEnabled: v.deliveryEnabled,
  pickupInstructions: v.pickupInstructions ?? "",
  avgPrepMinutes: String(v.avgPrepMinutes),
});

/** A pickup/delivery choice card (DESIGN.md RadioCard look; both can be on, so it is a checkbox). */
function ServiceCard({
  icon: Icon,
  title,
  description,
  checked,
  onChange,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative flex items-start gap-3 rounded-xl border-2 p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:opacity-60",
        checked ? "border-navy bg-navy-50" : "border-line bg-white hover:border-navy/40",
      )}
    >
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-lg",
          checked ? "bg-navy text-white" : "bg-navy-50 text-navy",
        )}
      >
        <Icon size={20} strokeWidth={1.75} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-6">
        <span className="text-[15px] font-bold text-navy">{title}</span>
        <span className="text-[13px] leading-[18px] text-ink-muted">{description}</span>
      </span>
      <span
        aria-hidden
        className={cn(
          "absolute top-3 right-3 grid size-5 place-items-center rounded-full border-2",
          checked ? "border-navy bg-navy text-white" : "border-line bg-white",
        )}
      >
        {checked ? <Check size={12} strokeWidth={3} /> : null}
      </span>
    </button>
  );
}

function ProfileForm({ vendor, readOnly }: { vendor: PrivateVendorDto; readOnly: boolean }) {
  const { active } = useVendor();
  const regions = useConfig()?.regions ?? [];
  const update = useUpdateProfile(active.id);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: toForm(vendor) });
  const [region, pickup, delivery, description, prep] = useWatch({
    control,
    name: ["region", "pickupEnabled", "deliveryEnabled", "description", "avgPrepMinutes"],
  });
  const guard = useUnsavedChanges(isDirty && !isSubmitting);

  async function onSubmit(values: Form) {
    setFormError(null);
    if (!values.pickupEnabled && !values.deliveryEnabled) {
      setError("pickupEnabled", { message: "Offer pickup, delivery or both." });
      return;
    }
    const phone = parseGhanaPhone(values.phone);
    if (!phone.ok) {
      setError("phone", { message: phoneProblemMessage(phone.problem) });
      return;
    }
    try {
      const saved = await update.mutateAsync({
        name: values.name.trim(),
        description: values.description.trim() || null,
        phone: phone.e164,
        email: values.email.trim() || null,
        region: values.region,
        town: values.town.trim(),
        area: values.area.trim(),
        landmark: values.landmark.trim() || null,
        digitalAddress: values.digitalAddress.trim().toUpperCase() || null,
        pickupEnabled: values.pickupEnabled,
        deliveryEnabled: values.deliveryEnabled,
        pickupInstructions: values.pickupInstructions.trim() || null,
        avgPrepMinutes: Number(values.avgPrepMinutes),
      });
      reset(toForm(saved));
    } catch (error) {
      if (!applyApiErrors(error, setError, FIELDS)) setFormError(errorMessage(error));
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
      <Section
        id="profile"
        title="Profile"
        description="Your name, story and where to find you, as customers see them."
        ownerOnly
        readOnly={readOnly}
      >
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <Group title="About your store">
          <FormField label="Store name" error={errors.name?.message} required>
            {(c) => <Input {...c} maxLength={100} {...register("name")} />}
          </FormField>
          <FormField
            label="About your food"
            hint="(optional)"
            help={`What makes your food special. ${description.length}/1000`}
            error={errors.description?.message}
          >
            {(c) => (
              <Textarea
                {...c}
                rows={4}
                maxLength={1000}
                placeholder="Home-style waakye and jollof, cooked fresh every morning."
                {...register("description")}
              />
            )}
          </FormField>
        </Group>
        <Group title="Contact">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Store phone"
              help="Customers call this about their orders."
              error={errors.phone?.message}
              required
            >
              {(c) => <PhoneInput {...c} {...register("phone")} />}
            </FormField>
            <FormField label="Email" hint="(optional)" error={errors.email?.message}>
              {(c) => <Input {...c} type="email" autoComplete="email" {...register("email")} />}
            </FormField>
          </div>
        </Group>
        <Group title="Location">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Region" error={errors.region?.message} required>
              {(c) => (
                <Select
                  id={c.id}
                  value={region}
                  onValueChange={(value) => setValue("region", value, { shouldDirty: true })}
                  options={regions.map((r) => ({ value: r, label: r }))}
                />
              )}
            </FormField>
            <FormField label="Town" error={errors.town?.message} required>
              {(c) => <Input {...c} maxLength={80} {...register("town")} />}
            </FormField>
            <FormField label="Area" error={errors.area?.message} required>
              {(c) => <Input {...c} maxLength={100} {...register("area")} />}
            </FormField>
            <FormField label="Landmark" hint="(optional)" error={errors.landmark?.message}>
              {(c) => (
                <Input
                  {...c}
                  maxLength={150}
                  placeholder="Near the Total filling station"
                  {...register("landmark")}
                />
              )}
            </FormField>
            <FormField
              label="GhanaPostGPS address"
              hint="(optional)"
              error={errors.digitalAddress?.message}
            >
              {(c) => (
                <Input
                  {...c}
                  autoCapitalize="characters"
                  placeholder="GA-184-5432"
                  {...register("digitalAddress")}
                />
              )}
            </FormField>
          </div>
        </Group>
      </Section>

      <Section
        id="service"
        title="Service"
        description="How customers get their food and how long it usually takes."
        status={{
          text:
            [pickup && "Pickup", delivery && "Delivery"].filter(Boolean).join(" + ") ||
            "Nothing on",
          tone: pickup || delivery ? "info" : "danger",
        }}
        ownerOnly
        readOnly={readOnly}
      >
        <div className="flex flex-col gap-2">
          <div role="group" aria-label="Ways to get the food" className="grid gap-3 sm:grid-cols-2">
            <ServiceCard
              icon={Store}
              title="Pickup"
              description="Customers collect from your location with a 2-digit code."
              checked={pickup}
              onChange={(checked) => setValue("pickupEnabled", checked, { shouldDirty: true })}
            />
            <ServiceCard
              icon={Bike}
              title="Delivery"
              description="Your delivery guy brings it to the zones below."
              checked={delivery}
              onChange={(checked) => setValue("deliveryEnabled", checked, { shouldDirty: true })}
            />
          </div>
          {errors.pickupEnabled?.message ? (
            <p role="alert" className="text-[13px] font-semibold text-danger">
              {errors.pickupEnabled.message}
            </p>
          ) : null}
        </div>
        {pickup ? (
          <FormField
            label="Pickup instructions"
            hint="(optional)"
            help="Shown to customers once their order is ready."
            error={errors.pickupInstructions?.message}
          >
            {(c) => (
              <Textarea
                {...c}
                rows={2}
                maxLength={500}
                placeholder="Ask for Auntie Ama at the blue kiosk."
                {...register("pickupInstructions")}
              />
            )}
          </FormField>
        ) : null}
        <FormField
          label="Average preparation time"
          help="Customers see this as a guide on your storefront."
          error={errors.avgPrepMinutes?.message}
          required
        >
          {(c) => (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                {...c}
                type="number"
                inputMode="numeric"
                min={1}
                max={240}
                step={1}
                className="w-28"
                suffix="min"
                {...register("avgPrepMinutes")}
              />
              {PREP_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() =>
                    setValue("avgPrepMinutes", String(m), {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                  aria-pressed={prep === String(m)}
                  className={cn(
                    "h-9 rounded-full border px-3 text-[13px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
                    prep === String(m)
                      ? "border-navy bg-navy text-white"
                      : "border-line bg-white text-navy hover:bg-navy-50",
                  )}
                >
                  {m} min
                </button>
              ))}
            </div>
          )}
        </FormField>
      </Section>

      {readOnly || !isDirty ? null : (
        <div
          role="region"
          aria-label="Unsaved changes"
          className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex animate-pop-in flex-wrap items-center gap-3 rounded-2xl border border-gold bg-white p-3 shadow-raised md:bottom-4"
        >
          <p className="mr-auto text-[14px] font-semibold text-navy">
            You have unsaved changes to your profile or service.
          </p>
          <Button
            variant="ghost"
            onClick={() => {
              reset(toForm(vendor));
              setFormError(null);
            }}
            disabled={isSubmitting}
          >
            Discard
          </Button>
          <NetworkButton type="submit" loading={isSubmitting} loadingLabel="Saving…">
            Save changes
          </NetworkButton>
        </div>
      )}
      {guard}
    </form>
  );
}

/* ------------------------------------------------------------------ preview */

/** The public storefront component, filled from the workspace's own data so it also works before the store is live. */
function Preview({
  vendor,
  open,
  onOpenChange,
}: {
  vendor: PrivateVendorDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { active } = useVendor();
  const meals = useMeals(active.id);
  const groups = new Map<string, StorefrontDto["menu"][number]>();
  for (const meal of meals.data?.filter((m) => !m.isArchived) ?? []) {
    const key = meal.categoryId ?? "other";
    const group = groups.get(key) ?? {
      categoryId: meal.categoryId,
      categoryName: meal.categoryName ?? "Other",
      meals: [],
    };
    group.meals.push(meal);
    groups.set(key, group);
  }
  const data: StorefrontDto = {
    vendor,
    deliveryZones: vendor.deliveryZones.filter((z) => z.isActive),
    menu: [...groups.values()],
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Storefront preview"
      description="What customers see. Buttons don't work in the preview."
      className="md:max-w-4xl"
    >
      {meals.isPending ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (
        <div inert className="pb-6">
          <StorefrontView data={data} />
        </div>
      )}
    </Sheet>
  );
}

/* ------------------------------------------------------------------ page */

export function StorefrontEditor() {
  const { active } = useVendor();
  const query = useMyVendor(active.id);
  const now = useNowMinute();
  const [preview, setPreview] = useState(false);
  const readOnly = active.role !== "OWNER";

  const header = (
    <VendorPageHeader
      title="Storefront"
      description="Shape how customers see your business, from your story and images to when and where you deliver."
      action={
        <Button
          variant="outline"
          className="border-white/60 bg-transparent text-white hover:bg-white/10"
          onClick={() => setPreview(true)}
          disabled={!query.data}
        >
          <Eye size={18} strokeWidth={1.75} aria-hidden />
          Preview storefront
        </Button>
      }
    />
  );

  if (query.isPending) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        {header}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-2xl" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        {header}
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  }
  const vendor = query.data;
  const label = storeLabel(vendor, now);
  const openDays = new Set(vendor.hours.map((h) => h.dayOfWeek)).size;
  const activeZones = vendor.deliveryZones.filter((z) => z.isActive).length;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      {header}
      {readOnly ? (
        <FormAlert tone="info">
          You&apos;re staff in this workspace: you can open or pause the store. Everything else is
          managed by the owner.
        </FormAlert>
      ) : null}
      <Glance vendor={vendor} />
      <SectionNav />
      <Section
        id="availability"
        title="Availability"
        description="Open, close or pause new orders. Staff can do this too."
        status={label}
      >
        <AvailabilityControls vendor={vendor} />
      </Section>
      <Section
        id="images"
        title="Images"
        description="Your cover and logo are the first thing customers see. Tap Edit to replace or remove one."
        status={
          vendor.logoUrl && vendor.coverUrl
            ? { text: "Complete", tone: "success" }
            : {
                text: vendor.logoUrl || vendor.coverUrl ? "1 of 2 added" : "Not added",
                tone: "warning",
              }
        }
        ownerOnly
        readOnly={readOnly}
      >
        <BrandImages vendor={vendor} readOnly={readOnly} />
      </Section>
      <ProfileForm vendor={vendor} readOnly={readOnly} />
      <Section
        id="hours"
        title="Opening hours"
        description="Ghana time. Switch a day off when you're closed; add a break if you close for a while."
        status={
          openDays
            ? { text: `${openDays} ${openDays === 1 ? "day" : "days"} a week`, tone: "info" }
            : { text: "Not set", tone: "warning" }
        }
        ownerOnly
        readOnly={readOnly}
      >
        <HoursEditor key={JSON.stringify(vendor.hours)} vendor={vendor} readOnly={readOnly} />
      </Section>
      <Section
        id="zones"
        title="Delivery zones"
        description="Where you deliver, the fee and any minimum order. Customers choose a zone at checkout."
        status={
          !vendor.deliveryEnabled
            ? { text: "Delivery off", tone: "neutral" }
            : { text: `${activeZones} active`, tone: activeZones ? "success" : "warning" }
        }
        ownerOnly
        readOnly={readOnly}
      >
        <ZonesSection vendor={vendor} readOnly={readOnly} />
      </Section>
      <Preview vendor={vendor} open={preview} onOpenChange={setPreview} />
    </div>
  );
}
