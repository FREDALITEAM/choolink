"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch, type Path } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { ImageUploader } from "@/components/shared/ImageUploader";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { Textarea } from "@/components/ui/Textarea";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import type { ImageDto, MealDto } from "@/lib/api/types/marketplace";
import type { MealInput } from "@/lib/api/types/vendor";
import { toMoneyString } from "@/lib/format/money";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { toast } from "@/lib/toast";
import { useSetting } from "@/lib/config/ConfigProvider";
import { useVendor } from "../VendorContext";
import {
  useArchiveMeal,
  useCategories,
  useExtraAvailability,
  useExtraOptionAvailability,
  useMeal,
  useSaveMeal,
  useStoreMeal,
} from "../hooks";

const NONE = "none";

const money = (label: string, allowZero: boolean) =>
  z
    .string()
    .trim()
    .min(1, `Enter the ${label}.`)
    .refine((v) => toMoneyString(v) !== null, `Enter the ${label} like 25 or 25.50.`)
    .refine(
      (v) => allowZero || Number(toMoneyString(v) ?? "0") > 0,
      `The ${label} must be more than 0.`,
    );

const minutes = z
  .string()
  .trim()
  .refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 240), {
    message: "Enter between 1 and 240 minutes, or leave it empty.",
  });

const schema = z.object({
  name: z.string().trim().min(2, "Enter a name of at least 2 characters.").max(100),
  categoryId: z.string(),
  priceGhs: money("price", false),
  description: z.string().max(1000, "Keep the description under 1000 characters."),
  prepMinutes: minutes,
  stockQuantity: z
    .string()
    .refine(
      (value) =>
        value === "" || (/^\d+$/.test(value) && Number(value) >= 0 && Number(value) <= 100000),
      "Enter a whole number from 0 to 100,000, or leave it empty.",
    ),
  extras: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().trim().min(1, "Name this extra.").max(60),
        maxQuantity: z
          .string()
          .refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 10, "1 to 10."),
        isAvailable: z.boolean(),
        options: z
          .array(
            z.object({
              id: z.string().optional(),
              label: z.string().trim().max(40, "Keep the option label under 40 characters."),
              priceGhs: money("option price", true),
              isAvailable: z.boolean(),
            }),
          )
          .min(1, "Add at least one price option.")
          .max(3, "An extra can have at most 3 price options.")
          .superRefine((options, ctx) => {
            if (options.length > 1) {
              options.forEach((option, index) => {
                if (!option.label.trim()) {
                  ctx.addIssue({
                    code: "custom",
                    path: [index, "label"],
                    message: "Add a label when this extra has multiple prices.",
                  });
                }
              });
            }
            const labels = new Map<string, number>();
            options.forEach((option, index) => {
              const normalized = option.label.trim().toLocaleLowerCase();
              if (!normalized) return;
              if (labels.has(normalized)) {
                ctx.addIssue({
                  code: "custom",
                  path: [index, "label"],
                  message: "Option labels must be unique for this extra.",
                });
              } else {
                labels.set(normalized, index);
              }
            });
          }),
      }),
    )
    .max(30, "A meal can have at most 30 extras.")
    .superRefine((extras, ctx) => {
      const names = new Map<string, number>();
      extras.forEach((extra, index) => {
        const normalized = extra.name.trim().toLocaleLowerCase();
        if (!normalized) return;
        if (names.has(normalized)) {
          ctx.addIssue({
            code: "custom",
            path: [index, "name"],
            message: "Extra names must be unique. Add price options to one extra instead.",
          });
        } else {
          names.set(normalized, index);
        }
      });
    }),
});
type Form = z.infer<typeof schema>;

const FIELDS = ["name", "categoryId", "priceGhs", "description", "prepMinutes"] as const;

function toForm(meal: MealDto | null): Form {
  return {
    name: meal?.name ?? "",
    categoryId: meal?.categoryId ?? NONE,
    priceGhs: meal?.priceGhs ?? "",
    description: meal?.description ?? "",
    prepMinutes: meal?.prepMinutes ? String(meal.prepMinutes) : "",
    stockQuantity:
      meal?.stockQuantity == null || meal.stockQuantity === undefined
        ? ""
        : String(meal.stockQuantity),
    extras:
      meal?.extras.map((e) => ({
        id: e.id,
        name: e.name,
        maxQuantity: String(e.maxQuantity),
        isAvailable: e.isAvailable,
        options: e.options.map((option) => ({
          id: option.id,
          label: option.label ?? "",
          priceGhs: option.priceGhs,
          isAvailable: option.isAvailable,
        })),
      })) ?? [],
  };
}

function toInput(values: Form, stockTracking: boolean): MealInput {
  return {
    name: values.name.trim(),
    description: values.description.trim() || null,
    categoryId: values.categoryId === NONE ? null : values.categoryId,
    priceGhs: toMoneyString(values.priceGhs) ?? values.priceGhs,
    prepMinutes: values.prepMinutes ? Number(values.prepMinutes) : null,
    ...(stockTracking
      ? { stockQuantity: values.stockQuantity === "" ? null : Number(values.stockQuantity) }
      : {}),
    extras: values.extras.map((e) => ({
      ...(e.id ? { id: e.id } : {}),
      name: e.name.trim(),
      maxQuantity: Number(e.maxQuantity),
      isAvailable: e.isAvailable,
      options: e.options.map((option) => ({
        ...(option.id ? { id: option.id } : {}),
        ...(option.label.trim() ? { label: option.label.trim() } : {}),
        priceGhs: toMoneyString(option.priceGhs) ?? option.priceGhs,
        isAvailable: option.isAvailable,
      })),
    })),
  };
}

function Photos({ meal }: { meal: MealDto }) {
  const { active } = useVendor();
  const store = useStoreMeal(active.id);

  async function remove(image: ImageDto) {
    try {
      store((await api.delete<MealDto>(`vendor/meals/${meal.id}/images/${image.id}`)).data);
      toast.success("Photo removed.");
    } catch (error) {
      toast.error(error);
    }
  }

  async function reorder(ids: string[]) {
    const before = meal;
    const byId = new Map(meal.images.map((i) => [i.id, i]));
    store({
      ...meal,
      images: ids.map((id) => byId.get(id)).filter((i): i is ImageDto => Boolean(i)),
    });
    try {
      store(
        (
          await api.put<MealDto>(`vendor/meals/${meal.id}/images/order`, {
            body: { imageIds: ids },
          })
        ).data,
      );
    } catch (error) {
      store(before);
      toast.error(error);
    }
  }

  return (
    <ImageUploader
      images={meal.images}
      uploadPath={`vendor/meals/${meal.id}/images`}
      vendorId={active.id}
      max={3}
      label="Photos (the first one is the cover)"
      onUploaded={(data) => store(data as MealDto)}
      onRemove={(image) => void remove(image)}
      onReorder={(ids) => void reorder(ids)}
    />
  );
}

function EditorForm({ meal }: { meal: MealDto | null }) {
  const router = useRouter();
  const { active } = useVendor();
  const stockTracking = useSetting("menu.stock_tracking", false);
  const categories = useCategories();
  const save = useSaveMeal(active.id);
  const archive = useArchiveMeal(active.id);
  const setExtraAvailable = useExtraAvailability(active.id);
  const setExtraOptionAvailable = useExtraOptionAvailability(active.id);
  const [formError, setFormError] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [photoMeal, setPhotoMeal] = useState<MealDto | null>(null);
  const [photoUploaded, setPhotoUploaded] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: toForm(meal) });
  const extras = useFieldArray({ control, name: "extras" });
  const categoryId = useWatch({ control, name: "categoryId" });
  const extraValues = useWatch({ control, name: "extras" });
  const guard = useUnsavedChanges(isDirty && !isSubmitting);

  async function onSubmit(values: Form) {
    setFormError(null);
    try {
      const saved = await save.mutateAsync({
        id: meal?.id,
        input: toInput(values, stockTracking),
      });
      if (meal) {
        reset(toForm(saved));
        toast.success("Meal saved.");
      } else {
        reset(toForm(null));
        setPhotoMeal(saved);
        setPhotoUploaded(false);
        toast.success("Meal added.");
      }
    } catch (error) {
      const placed = applyApiErrors(error, setError, FIELDS);
      let nestedPlaced = false;
      if (error instanceof ApiError) {
        for (const detail of error.details) {
          const field = detail.field?.replace(/\[(\d+)\]/g, ".$1");
          if (
            field &&
            /^extras\.\d+\.(name|maxQuantity|options\.\d+\.(label|priceGhs))$/.test(field)
          ) {
            setError(field as Path<Form>, { type: "server", message: detail.message });
            nestedPlaced = true;
          }
        }
      }
      if (!placed && !nestedPlaced) {
        const duplicateName =
          error instanceof ApiError && error.message.toLowerCase().includes("unique");
        setFormError(
          duplicateName
            ? "Each extra needs a unique name. To offer different prices for one extra, add price options to it."
            : errorMessage(error),
        );
      }
    }
  }

  function finishPhotoSetup() {
    setPhotoMeal(null);
    setPhotoUploaded(false);
    reset(toForm(null));
    router.replace("/vendor/menu" as Route);
  }

  async function confirmArchive() {
    if (!meal) return;
    try {
      await archive.mutateAsync({ id: meal.id, restore: false });
      setArchiveOpen(false);
      reset(toForm(meal));
      router.push("/vendor/menu" as Route);
    } catch {
      // The hook shows the message.
    }
  }

  const categoryOptions = [
    { value: NONE, label: "No category" },
    ...(categories.data ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];
  if (meal?.categoryId && !categories.data?.some((c) => c.id === meal.categoryId)) {
    categoryOptions.push({
      value: meal.categoryId,
      label: meal.categoryName ?? "Current category",
    });
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      className="mx-auto flex w-full max-w-2xl flex-col gap-5"
    >
      <Link
        href={"/vendor/menu" as Route}
        className="w-fit text-[15px] font-semibold text-navy hover:underline"
      >
        ← Menu
      </Link>
      <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
        {meal ? meal.name : "Add a meal"}
      </h1>
      {meal?.isArchived ? (
        <FormAlert tone="info">
          This meal is archived. Restore it from the Archived tab of your menu to edit it.
        </FormAlert>
      ) : null}
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <FormField label="Name" error={errors.name?.message} required>
          {(c) => (
            <Input {...c} maxLength={100} placeholder="Jollof with chicken" {...register("name")} />
          )}
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Price" error={errors.priceGhs?.message} required>
            {(c) => <MoneyInput {...c} {...register("priceGhs")} />}
          </FormField>
          <FormField
            label="Category"
            error={
              errors.categoryId?.message ??
              (categories.isError ? "Categories could not be loaded. Try again later." : undefined)
            }
          >
            {(c) => (
              <Select
                id={c.id}
                value={categoryId}
                disabled={categories.isPending}
                onValueChange={(value) => setValue("categoryId", value, { shouldDirty: true })}
                options={categoryOptions}
              />
            )}
          </FormField>
        </div>
        {stockTracking ? (
          <FormField
            label="Portions left"
            hint="(optional)"
            help="Leave empty if you are not counting portions. Set it to 0 when sold out."
            error={errors.stockQuantity?.message}
          >
            {(c) => (
              <Input
                {...c}
                type="number"
                inputMode="numeric"
                min={0}
                max={100000}
                step={1}
                className="max-w-40"
                {...register("stockQuantity")}
              />
            )}
          </FormField>
        ) : null}
        <FormField label="Description" hint="(optional)" error={errors.description?.message}>
          {(c) => (
            <Textarea
              {...c}
              rows={3}
              maxLength={1000}
              placeholder="What's in it, portion size, how spicy…"
              {...register("description")}
            />
          )}
        </FormField>
        <FormField
          label="Preparation time in minutes"
          hint="(optional)"
          help="Leave empty to use your store's average."
          error={errors.prepMinutes?.message}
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
              {...register("prepMinutes")}
            />
          )}
        </FormField>
      </Card>

      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-[18px] leading-6 font-bold text-navy">Extras</h2>
          <p className="text-[15px] leading-[22px] text-ink-muted">
            Add-ons customers can choose, like extra meat or a drink. Removing one here takes it off
            when you save.
          </p>
        </div>
        {errors.extras?.root?.message || errors.extras?.message ? (
          <FormAlert>{errors.extras?.root?.message ?? errors.extras?.message}</FormAlert>
        ) : null}
        <ul className="flex flex-col gap-3">
          {extras.fields.map((field, index) => {
            const saved = Boolean(meal && field.id && extraValues?.[index]?.id);
            const current = extraValues?.[index];
            const fieldErrors = errors.extras?.[index];
            const optionValues = current?.options ?? [];
            return (
              <li key={field.id} className="flex flex-col gap-3 rounded-xl border border-line p-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_6rem]">
                  <FormField label="Extra" error={fieldErrors?.name?.message} required>
                    {(c) => <Input {...c} maxLength={60} {...register(`extras.${index}.name`)} />}
                  </FormField>
                  <FormField label="Max qty" error={fieldErrors?.maxQuantity?.message}>
                    {(c) => (
                      <Input
                        {...c}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={10}
                        step={1}
                        {...register(`extras.${index}.maxQuantity`)}
                      />
                    )}
                  </FormField>
                </div>
                <div className="flex flex-col gap-3 rounded-lg bg-canvas p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[14px] font-semibold text-navy">Price options</h3>
                    <span className="text-[12px] text-ink-muted">Up to 3</span>
                  </div>
                  {optionValues.map((option, optionIndex) => {
                    const optionErrors = fieldErrors?.options?.[optionIndex];
                    const optionSaved = Boolean(saved && option.id);
                    return (
                      <div
                        key={option.id ?? optionIndex}
                        className="flex flex-col gap-2 rounded-lg border border-line bg-white p-3"
                      >
                        {optionValues.length > 1 ? (
                          <FormField
                            label="Option label"
                            error={optionErrors?.label?.message}
                            required
                          >
                            {(c) => (
                              <Input
                                {...c}
                                maxLength={40}
                                placeholder="e.g. Small, Large, Drumstick"
                                {...register(`extras.${index}.options.${optionIndex}.label`)}
                              />
                            )}
                          </FormField>
                        ) : (
                          <FormField
                            label="Option label"
                            error={optionErrors?.label?.message}
                            hint="(optional for one price)"
                          >
                            {(c) => (
                              <Input
                                {...c}
                                maxLength={40}
                                placeholder="Optional"
                                {...register(`extras.${index}.options.${optionIndex}.label`)}
                              />
                            )}
                          </FormField>
                        )}
                        <div className="flex flex-wrap items-end justify-between gap-3">
                          <FormField
                            label="Price"
                            error={optionErrors?.priceGhs?.message}
                            required
                            className="w-full sm:max-w-44"
                          >
                            {(c) => (
                              <MoneyInput
                                {...c}
                                {...register(`extras.${index}.options.${optionIndex}.priceGhs`)}
                              />
                            )}
                          </FormField>
                          {optionValues.length > 1 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-danger"
                              onClick={() =>
                                setValue(
                                  `extras.${index}.options`,
                                  optionValues.filter((_, i) => i !== optionIndex),
                                  { shouldDirty: true, shouldValidate: true },
                                )
                              }
                            >
                              <Trash2 size={15} aria-hidden />
                              Remove price
                            </Button>
                          ) : null}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 text-[13px] font-semibold text-navy">
                            <Switch
                              checked={option.isAvailable}
                              aria-label={`${option.label || current?.name || "Price option"} available`}
                              onCheckedChange={(isAvailable) => {
                                const extraId = current?.id;
                                const optionId = option.id;
                                if (optionSaved && meal && extraId && optionId) {
                                  setExtraOptionAvailable({
                                    meal,
                                    extraId,
                                    optionId,
                                    isAvailable,
                                  });
                                  setValue(
                                    `extras.${index}.options.${optionIndex}.isAvailable`,
                                    isAvailable,
                                    { shouldDirty: false },
                                  );
                                } else {
                                  setValue(
                                    `extras.${index}.options.${optionIndex}.isAvailable`,
                                    isAvailable,
                                    { shouldDirty: true },
                                  );
                                }
                              }}
                            />
                            <span>{option.isAvailable ? "Available" : "Sold out"}</span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                  {optionValues.length < 3 ? (
                    <button
                      type="button"
                      className="w-fit rounded text-[13px] font-semibold text-navy underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                      onClick={() =>
                        setValue(
                          `extras.${index}.options`,
                          [...optionValues, { label: "", priceGhs: "", isAvailable: true }],
                          { shouldDirty: true, shouldValidate: true },
                        )
                      }
                    >
                      Add another price
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-3 text-[15px] font-semibold text-navy">
                    <Switch
                      checked={current?.isAvailable ?? true}
                      aria-label={`${current?.name || "Extra"} available`}
                      onCheckedChange={(isAvailable) => {
                        const id = current?.id;
                        if (saved && meal && id) {
                          // Saved extras switch at once, like the menu list; the form follows without becoming "unsaved".
                          setExtraAvailable({ meal, extraId: id, isAvailable });
                          setValue(`extras.${index}.isAvailable`, isAvailable, {
                            shouldDirty: false,
                          });
                        } else {
                          setValue(`extras.${index}.isAvailable`, isAvailable, {
                            shouldDirty: true,
                          });
                        }
                      }}
                    />
                    <span aria-hidden>
                      {current?.isAvailable === false ? "Sold out" : "Available"}
                    </span>
                  </label>
                  <div className="flex gap-1">
                    <IconButton
                      label="Move up"
                      variant="ghost"
                      disabled={index === 0}
                      onClick={() => extras.move(index, index - 1)}
                    >
                      <ArrowUp size={18} strokeWidth={1.75} />
                    </IconButton>
                    <IconButton
                      label="Move down"
                      variant="ghost"
                      disabled={index === extras.fields.length - 1}
                      onClick={() => extras.move(index, index + 1)}
                    >
                      <ArrowDown size={18} strokeWidth={1.75} />
                    </IconButton>
                    <IconButton
                      label="Remove extra"
                      variant="ghost"
                      onClick={() => extras.remove(index)}
                    >
                      <Trash2 size={18} strokeWidth={1.75} />
                    </IconButton>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={extras.fields.length >= 30}
          onClick={() =>
            extras.append({
              name: "",
              maxQuantity: "1",
              isAvailable: true,
              options: [{ label: "", priceGhs: "", isAvailable: true }],
            })
          }
        >
          <Plus size={18} strokeWidth={2} aria-hidden />
          Add an extra
        </Button>
      </Card>

      {meal ? (
        <Card className="flex flex-col gap-3 p-4 md:p-5">
          <h2 className="text-[18px] leading-6 font-bold text-navy">Photos</h2>
          <Photos meal={meal} />
        </Card>
      ) : null}

      {meal && !meal.isArchived ? (
        <Card className="flex flex-col gap-3 p-4 md:p-5">
          <h2 className="text-[18px] leading-6 font-bold text-navy">Archive</h2>
          <p className="text-[15px] leading-[22px] text-ink-muted">
            Takes the meal off your menu. Past orders keep it, and you can restore it later.
          </p>
          <Button
            type="button"
            variant="outline"
            className="w-fit"
            onClick={() => setArchiveOpen(true)}
          >
            Archive meal
          </Button>
        </Card>
      ) : null}

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur md:bottom-0 md:mx-0 md:rounded-xl md:border">
        <NetworkButton
          type="submit"
          size="lg"
          fullWidth
          loading={isSubmitting}
          loadingLabel="Saving…"
          disabled={meal?.isArchived || (Boolean(meal) && !isDirty)}
        >
          {meal ? (isDirty ? "Save changes" : "Saved") : "Add meal"}
        </NetworkButton>
      </div>

      {photoMeal ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) finishPhotoSetup();
          }}
          title={photoUploaded ? "Photo added" : `Add a photo for ${photoMeal.name}`}
          description={
            photoUploaded
              ? "Your meal is ready for customers."
              : "A clear photo helps customers choose your meal."
          }
          className="max-w-lg"
          footer={
            <>
              {!photoUploaded ? (
                <Button type="button" variant="outline" onClick={finishPhotoSetup}>
                  Skip for now
                </Button>
              ) : null}
              <Button type="button" onClick={finishPhotoSetup}>
                {photoUploaded ? "Done" : "Finish"}
              </Button>
            </>
          }
        >
          {photoUploaded ? (
            <div className="rounded-xl border border-success/20 bg-success/5 px-4 py-3 text-[15px] font-semibold text-success">
              Photo uploaded successfully.
            </div>
          ) : null}
          <ImageUploader
            images={photoMeal.images}
            uploadPath={`vendor/meals/${photoMeal.id}/images`}
            vendorId={active.id}
            max={1}
            label="Meal photo"
            chooseLabel="Choose meal photo"
            onUploaded={(data) => {
              const uploaded = data as MealDto;
              setPhotoMeal(uploaded);
              setPhotoUploaded(true);
            }}
          />
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Archive ${meal?.name ?? "this meal"}?`}
        description="Customers won't see it any more. You can restore it from the Archived tab."
        confirmLabel="Archive"
        destructive
        loading={archive.isPending}
        loadingLabel="Archiving…"
        onConfirm={() => void confirmArchive()}
      />
      {guard}
    </form>
  );
}

export function MealEditor({ id }: { id: string | null }) {
  if (!id) return <EditorForm meal={null} />;
  return <ExistingMeal id={id} />;
}

function ExistingMeal({ id }: { id: string }) {
  const { active } = useVendor();
  const query = useMeal(active.id, id);
  if (query.isPending) {
    return (
      <div aria-busy="true" className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  }
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return (
        <EmptyState
          headingLevel={1}
          title="We can't find this meal"
          description="It may belong to another workspace."
          action={
            <Button asChild>
              <Link href={"/vendor/menu" as Route}>Back to the menu</Link>
            </Button>
          }
        />
      );
    }
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  // Keyed by id so the form starts from the saved meal; later cache updates (photos, switches) flow in as props.
  return <EditorForm key={query.data.id} meal={query.data} />;
}
