"use client";

import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import Image from "next/image";
import { Eye, ImagePlus, Lock, Store } from "lucide-react";
import { ImageUploader } from "@/components/shared/ImageUploader";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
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
import type { ImageDto, StorefrontDto } from "@/lib/api/types/marketplace";
import type { PrivateVendorDto } from "@/lib/api/types/vendor";
import { useConfig } from "@/lib/config/ConfigProvider";
import { formatPhone, parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { toast } from "@/lib/toast";
import { authKeys } from "@/features/auth/keys";
import { StorefrontView } from "@/features/marketplace/StorefrontView";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { AvailabilityControls } from "../StoreStatusControl";
import { useVendor } from "../VendorContext";
import {
  useMeals,
  useMyVendor,
  useRemoveVendorImage,
  useUpdateProfile,
  vendorKeys,
} from "../hooks";
import { HoursEditor } from "./HoursEditor";
import { ZonesSection } from "./ZonesSection";

function Section({
  id,
  title,
  description,
  ownerOnly,
  readOnly,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  ownerOnly?: boolean;
  readOnly?: boolean;
  children: ReactNode;
}) {
  return (
    <Card
      className="flex flex-col gap-4 border-navy-100 p-4 md:p-5"
      aria-labelledby={id}
      role="region"
    >
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-[18px] leading-6 font-bold text-navy">
          {title}
        </h2>
        {description ? (
          <p className="text-[15px] leading-[22px] text-ink-muted">{description}</p>
        ) : null}
        {ownerOnly && readOnly ? (
          <p className="flex items-center gap-1.5 text-[13px] leading-[18px] font-semibold text-ink-muted">
            <Lock size={14} strokeWidth={1.75} aria-hidden />
            Only the owner can change this.
          </p>
        ) : null}
      </div>
      {readOnly && ownerOnly ? (
        <fieldset disabled className="flex min-w-0 flex-col gap-4">
          {children}
        </fieldset>
      ) : (
        children
      )}
    </Card>
  );
}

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
  const [region, pickup, delivery] = useWatch({
    control,
    name: ["region", "pickupEnabled", "deliveryEnabled"],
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
        description="What customers see at the top of your storefront."
        ownerOnly
        readOnly={readOnly}
      >
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <FormField label="Store name" error={errors.name?.message} required>
          {(c) => <Input {...c} maxLength={100} {...register("name")} />}
        </FormField>
        <FormField label="About your food" hint="(optional)" error={errors.description?.message}>
          {(c) => <Textarea {...c} rows={3} maxLength={1000} {...register("description")} />}
        </FormField>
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
      </Section>

      <Section
        id="service"
        title="Service"
        description="How customers get their food and how long it usually takes."
        ownerOnly
        readOnly={readOnly}
      >
        <div className="flex flex-col gap-3">
          <Checkbox
            checked={pickup}
            onCheckedChange={(checked) => setValue("pickupEnabled", checked, { shouldDirty: true })}
            description="Customers collect from your location."
          >
            Pickup
          </Checkbox>
          <Checkbox
            checked={delivery}
            onCheckedChange={(checked) =>
              setValue("deliveryEnabled", checked, { shouldDirty: true })
            }
            description="You send a delivery guy to the delivery zones below."
          >
            Delivery
          </Checkbox>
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
          label="Average preparation time (minutes)"
          error={errors.avgPrepMinutes?.message}
          required
        >
          {(c) => (
            <Input
              {...c}
              type="number"
              inputMode="numeric"
              min={1}
              max={240}
              step={1}
              className="max-w-32"
              {...register("avgPrepMinutes")}
            />
          )}
        </FormField>
        {readOnly ? null : (
          <NetworkButton
            type="submit"
            className="w-fit"
            disabled={!isDirty}
            loading={isSubmitting}
            loadingLabel="Saving…"
          >
            Save profile and service
          </NetworkButton>
        )}
      </Section>
      {guard}
    </form>
  );
}

const asImages = (url: string | null, id: string): ImageDto[] =>
  url ? [{ id, url, cardUrl: url, sortOrder: 0 }] : [];

function Images({ vendor, readOnly }: { vendor: PrivateVendorDto; readOnly: boolean }) {
  const { active } = useVendor();
  const queryClient = useQueryClient();
  const remove = useRemoveVendorImage(active.id);
  const stored = (data: unknown, kind: "logo" | "cover") => {
    queryClient.setQueryData(vendorKeys.mine(active.id), data as PrivateVendorDto);
    if (kind === "logo") {
      void queryClient.invalidateQueries({ queryKey: authKeys.me() });
    }
    toast.success("Photo saved.");
  };
  const removeImage = (kind: "logo" | "cover") =>
    void remove
      .mutateAsync(kind)
      .then(() => toast.success("Photo removed."))
      .catch((error) => toast.error(error));

  return (
    <div className="flex flex-col gap-5">
      <div className="overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-sm">
        <div className="from-navy-800 to-navy-950 relative isolate flex min-h-44 items-end overflow-hidden bg-linear-to-br via-navy px-5 py-5 sm:min-h-56 sm:px-7">
          {vendor.coverUrl ? (
            <Image
              src={vendor.coverUrl}
              alt={`${vendor.name} cover`}
              fill
              unoptimized
              sizes="(max-width: 768px) 100vw, 720px"
              className="-z-20 object-cover"
            />
          ) : null}
          <div className="from-navy-950/85 via-navy-950/25 to-navy-950/10 absolute inset-0 -z-10 bg-linear-to-t" />
          <span className="bg-navy-950/35 absolute top-4 left-4 rounded-full border border-white/25 px-3 py-1 text-[11px] font-bold tracking-[0.12em] text-white uppercase backdrop-blur-sm sm:top-5 sm:left-6">
            Cover photo
          </span>
        </div>
        <div className="flex items-center gap-3 px-4 pb-4 sm:px-6 sm:pb-5">
          <div className="relative -mt-9 flex size-[76px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white text-navy shadow-lg sm:size-[88px]">
            {vendor.logoUrl ? (
              <Image
                src={vendor.logoUrl}
                alt={`${vendor.name} logo`}
                fill
                unoptimized
                sizes="88px"
                className="object-cover"
              />
            ) : (
              <Store size={32} strokeWidth={1.6} aria-hidden />
            )}
          </div>
          <div className="min-w-0 pt-2">
            <p className="text-[11px] font-bold tracking-[0.12em] text-ink-muted uppercase">
              Store logo
            </p>
            <p className="truncate text-sm font-semibold text-navy">{vendor.name}</p>
          </div>
          <div className="ml-auto hidden items-center gap-1.5 rounded-full bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-800 sm:flex">
            <ImagePlus size={14} strokeWidth={1.8} aria-hidden />
            Brand preview
          </div>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <ImageUploader
          label="Logo (square works best)"
          chooseLabel="Choose logo"
          compact
          editActions
          editLabel="logo"
          images={asImages(vendor.logoUrl, "logo")}
          uploadPath="vendor/logo"
          vendorId={active.id}
          max={1}
          onUploaded={(data) => stored(data, "logo")}
          onRemove={readOnly ? undefined : () => removeImage("logo")}
        />
        <ImageUploader
          label="Cover photo (wide)"
          chooseLabel="Choose cover"
          compact
          editActions
          editLabel="cover"
          images={asImages(vendor.coverUrl, "cover")}
          uploadPath="vendor/cover"
          vendorId={active.id}
          max={1}
          onUploaded={(data) => stored(data, "cover")}
          onRemove={readOnly ? undefined : () => removeImage("cover")}
        />
      </div>
    </div>
  );
}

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

export function StorefrontEditor() {
  const { active } = useVendor();
  const query = useMyVendor(active.id);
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
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        {header}
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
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

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      {header}
      {readOnly ? (
        <FormAlert tone="info">
          You&apos;re staff in this workspace: you can open or pause the store. Everything else is
          managed by the owner.
        </FormAlert>
      ) : null}
      <Section
        id="availability"
        title="Availability"
        description="Open, close or pause new orders. Staff can do this too."
      >
        <AvailabilityControls vendor={vendor} />
      </Section>
      <ProfileForm vendor={vendor} readOnly={readOnly} />
      <Section
        id="images"
        title="Images"
        description="A clear logo and a cover photo of your food or stall."
        ownerOnly
        readOnly={readOnly}
      >
        <Images vendor={vendor} readOnly={readOnly} />
      </Section>
      <Section
        id="hours"
        title="Opening hours"
        description="Times are Ghana time. Leave a day empty when you're closed."
        ownerOnly
        readOnly={readOnly}
      >
        <HoursEditor key={JSON.stringify(vendor.hours)} vendor={vendor} readOnly={readOnly} />
      </Section>
      <Section
        id="zones"
        title="Delivery zones"
        description="Where you deliver, the fee and any minimum order."
        ownerOnly
        readOnly={readOnly}
      >
        <ZonesSection vendor={vendor} readOnly={readOnly} />
      </Section>
      <Preview vendor={vendor} open={preview} onOpenChange={setPreview} />
    </div>
  );
}
