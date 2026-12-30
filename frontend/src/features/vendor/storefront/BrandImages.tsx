"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, ImagePlus, MapPin, RefreshCw, Store, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { MAX_UPLOAD_BYTES, uploadFile } from "@/lib/api/upload";
import type { PrivateVendorDto } from "@/lib/api/types/vendor";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { authKeys } from "@/features/auth/keys";
import { useVendor } from "../VendorContext";
import { useRemoveVendorImage, vendorKeys } from "../hooks";

type Kind = "logo" | "cover";
type Upload = { preview: string; progress: number; error?: string };

const MB = 1024 * 1024;
const NAMES: Record<Kind, string> = { logo: "logo", cover: "cover photo" };

/**
 * The storefront's brand header as customers see it (cover with the logo in front), edited in place.
 * "Edit logo" / "Edit cover" open Replace · Remove · Cancel. Replace keeps the current image until the new one is saved
 * (the API swaps them); Cancel closes the menu, or stops an upload that is still running.
 */
export function BrandImages({ vendor, readOnly }: { vendor: PrivateVendorDto; readOnly: boolean }) {
  const { active } = useVendor();
  const queryClient = useQueryClient();
  const remove = useRemoveVendorImage(active.id);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<Kind>("logo");
  const aborts = useRef(new Map<Kind, AbortController>());
  const [editing, setEditing] = useState<Kind | null>(null);
  const [uploads, setUploads] = useState<Partial<Record<Kind, Upload>>>({});
  const [confirmRemove, setConfirmRemove] = useState<Kind | null>(null);

  const urls: Record<Kind, string | null> = { logo: vendor.logoUrl, cover: vendor.coverUrl };

  useEffect(() => {
    const controllers = aborts.current;
    return () => controllers.forEach((c) => c.abort());
  }, []);

  function setUpload(kind: Kind, change: Upload | null) {
    setUploads((current) => {
      const previous = current[kind];
      if (previous?.preview && previous.preview !== change?.preview)
        URL.revokeObjectURL(previous.preview);
      const next = { ...current };
      if (change) next[kind] = change;
      else delete next[kind];
      return next;
    });
  }

  function choose(kind: Kind) {
    target.current = kind;
    input.current?.click();
  }

  async function upload(kind: Kind, file: File) {
    setEditing(null);
    if (!file.type.startsWith("image/")) {
      setUpload(kind, {
        preview: "",
        progress: 0,
        error: "Choose an image file (JPEG, PNG, WebP).",
      });
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUpload(kind, {
        preview: "",
        progress: 0,
        error: `That photo is ${(file.size / MB).toFixed(1)} MB. The limit is ${MAX_UPLOAD_BYTES / MB} MB.`,
      });
      return;
    }
    aborts.current.get(kind)?.abort();
    const controller = new AbortController();
    aborts.current.set(kind, controller);
    const preview = URL.createObjectURL(file);
    setUpload(kind, { preview, progress: 0 });
    try {
      const data = await uploadFile<PrivateVendorDto>(`vendor/${kind}`, file, {
        field: "image",
        vendorId: active.id,
        signal: controller.signal,
        onProgress: (progress) =>
          setUploads((current) =>
            current[kind] ? { ...current, [kind]: { ...current[kind], progress } } : current,
          ),
      });
      queryClient.setQueryData(vendorKeys.mine(active.id), data);
      if (kind === "logo") void queryClient.invalidateQueries({ queryKey: authKeys.me() });
      setUpload(kind, null);
      toast.success(kind === "logo" ? "Logo saved." : "Cover photo saved.");
    } catch (error) {
      if (controller.signal.aborted) return;
      setUpload(kind, {
        preview: "",
        progress: 0,
        error: error instanceof ApiError ? error.message : errorMessage(error),
      });
    } finally {
      if (aborts.current.get(kind) === controller) aborts.current.delete(kind);
    }
  }

  function cancel(kind: Kind) {
    aborts.current.get(kind)?.abort();
    aborts.current.delete(kind);
    setUpload(kind, null);
    setEditing(null);
  }

  async function removeImage(kind: Kind) {
    try {
      await remove.mutateAsync(kind);
      toast.success(kind === "logo" ? "Logo removed." : "Cover photo removed.");
      setConfirmRemove(null);
    } catch (error) {
      toast.error(error);
    }
  }

  const shown = (kind: Kind) => uploads[kind]?.preview || urls[kind];
  const busy = (kind: Kind) => Boolean(uploads[kind] && !uploads[kind]?.error);

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        {/* Cover */}
        <div className="relative isolate flex aspect-[16/7] min-h-40 items-start justify-end overflow-hidden bg-brand-navy p-3 sm:aspect-[16/5] sm:p-4">
          {shown("cover") ? (
            uploads.cover?.preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- a local preview cannot go through next/image
              <img
                src={uploads.cover.preview}
                alt=""
                className="absolute inset-0 -z-20 size-full object-cover opacity-70"
              />
            ) : (
              <Image
                src={vendor.coverUrl as string}
                alt={`${vendor.name} cover photo`}
                fill
                unoptimized
                sizes="(max-width: 768px) 100vw, 768px"
                className="-z-20 object-cover"
              />
            )
          ) : (
            <div
              aria-hidden
              className="absolute inset-0 -z-20 flex items-center justify-center text-white/25"
            >
              <div className="absolute -top-16 -left-10 size-56 rounded-full border border-gold/20" />
              <div className="absolute -right-12 -bottom-20 size-64 rounded-full border border-white/10" />
              <ImagePlus size={56} strokeWidth={1.2} />
            </div>
          )}
          <div
            aria-hidden
            className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-linear-to-t from-navy-900/70 to-transparent"
          />
          {busy("cover") ? (
            <Progress value={uploads.cover?.progress ?? 0} label="Uploading cover photo" />
          ) : null}
          {readOnly ? null : (
            <OverlayButton
              kind="cover"
              has={Boolean(urls.cover)}
              open={editing === "cover"}
              busy={busy("cover")}
              onClick={() =>
                urls.cover ? setEditing(editing === "cover" ? null : "cover") : choose("cover")
              }
            />
          )}
        </div>

        {/* Logo and name */}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 px-4 pb-4 sm:px-6 sm:pb-5">
          <div className="relative -mt-10 shrink-0 sm:-mt-12">
            <div className="relative flex size-20 items-center justify-center overflow-hidden rounded-2xl border-4 border-surface bg-navy-50 text-navy shadow-raised sm:size-24">
              {shown("logo") ? (
                uploads.logo?.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a local preview cannot go through next/image
                  <img
                    src={uploads.logo.preview}
                    alt=""
                    className="size-full object-cover opacity-70"
                  />
                ) : (
                  <Image
                    src={vendor.logoUrl as string}
                    alt={`${vendor.name} logo`}
                    fill
                    unoptimized
                    sizes="96px"
                    className="object-cover"
                  />
                )
              ) : (
                <Store size={34} strokeWidth={1.5} aria-hidden />
              )}
              {busy("logo") ? (
                <Progress value={uploads.logo?.progress ?? 0} label="Uploading logo" />
              ) : null}
            </div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 pb-1">
            <p className="truncate text-[18px] leading-6 font-bold text-navy">{vendor.name}</p>
            <p className="flex items-center gap-1 truncate text-[13px] leading-[18px] text-ink-muted">
              <MapPin size={14} strokeWidth={1.75} aria-hidden />
              {vendor.location.area}, {vendor.location.town}
            </p>
          </div>
          {readOnly ? null : (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                urls.logo ? setEditing(editing === "logo" ? null : "logo") : choose("logo")
              }
              disabled={busy("logo")}
              aria-expanded={urls.logo ? editing === "logo" : undefined}
            >
              <Camera size={16} strokeWidth={1.75} aria-hidden />
              {urls.logo ? "Edit logo" : "Add logo"}
            </Button>
          )}
        </div>

        {/* Replace · Remove · Cancel */}
        {editing ? (
          <div
            role="group"
            aria-label={`Change your ${NAMES[editing]}`}
            className="flex animate-fade-in flex-wrap items-center gap-2 border-t border-line bg-navy-50/60 px-4 py-3 sm:px-6"
          >
            <span className="mr-auto text-[14px] font-semibold text-navy">
              {editing === "logo" ? "Your logo" : "Your cover photo"}
            </span>
            <Button size="sm" onClick={() => choose(editing)}>
              <RefreshCw size={16} strokeWidth={1.75} aria-hidden />
              Replace
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-danger/40 text-danger hover:bg-danger-50"
              onClick={() => setConfirmRemove(editing)}
            >
              <Trash2 size={16} strokeWidth={1.75} aria-hidden />
              Remove
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        ) : null}

        {/* Uploading / failed */}
        {(["logo", "cover"] as const).map((kind) =>
          uploads[kind] ? (
            <div
              key={kind}
              role={uploads[kind]?.error ? "alert" : "status"}
              className={cn(
                "flex flex-wrap items-center gap-2 border-t border-line px-4 py-3 text-[14px] sm:px-6",
                uploads[kind]?.error ? "bg-danger-50 text-danger" : "text-ink",
              )}
            >
              <span className="mr-auto">
                {uploads[kind]?.error
                  ? uploads[kind]?.error
                  : `Uploading your ${NAMES[kind]}… ${Math.round((uploads[kind]?.progress ?? 0) * 100)}%`}
              </span>
              {uploads[kind]?.error ? (
                <Button size="sm" variant="outline" onClick={() => choose(kind)}>
                  Try another photo
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => cancel(kind)}>
                <X size={16} strokeWidth={1.75} aria-hidden />
                {uploads[kind]?.error ? "Dismiss" : "Cancel"}
              </Button>
            </div>
          ) : null,
        )}
      </div>

      <ul className="grid gap-2 text-[13px] leading-[18px] text-ink-muted sm:grid-cols-2">
        <li className="rounded-xl bg-navy-50/70 px-3 py-2">
          <strong className="font-semibold text-navy">Logo:</strong> square, at least 400 × 400. It
          is also your profile picture.
        </li>
        <li className="rounded-xl bg-navy-50/70 px-3 py-2">
          <strong className="font-semibold text-navy">Cover:</strong> a wide, bright photo of your
          food or stall. Up to {MAX_UPLOAD_BYTES / MB} MB each.
        </li>
      </ul>

      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        data-testid="brand-image-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(target.current, file);
          event.target.value = "";
        }}
      />

      <ConfirmDialog
        open={confirmRemove !== null}
        onOpenChange={(open) => !open && setConfirmRemove(null)}
        title={confirmRemove === "logo" ? "Remove your logo?" : "Remove your cover photo?"}
        description={
          confirmRemove === "logo"
            ? "Customers will see a plain store icon instead, and your profile picture goes with it."
            : "Your storefront will show a plain navy banner until you add another photo."
        }
        confirmLabel="Remove"
        destructive
        loading={remove.isPending}
        loadingLabel="Removing…"
        onConfirm={() => {
          if (confirmRemove) void removeImage(confirmRemove).then(() => setEditing(null));
        }}
      />
    </div>
  );
}

function OverlayButton({
  kind,
  has,
  open,
  busy,
  onClick,
}: {
  kind: Kind;
  has: boolean;
  open: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-expanded={has ? open : undefined}
      className="inline-flex h-10 items-center gap-2 rounded-full border border-white/40 bg-navy-900/55 px-4 text-[14px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-navy-900/75 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:opacity-60"
    >
      <Camera size={16} strokeWidth={1.75} aria-hidden />
      {has ? `Edit ${NAMES[kind]}` : `Add ${NAMES[kind]}`}
    </button>
  );
}

function Progress({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      className="absolute inset-x-3 bottom-3 h-2 overflow-hidden rounded-full bg-white/80"
    >
      <div
        className="h-full bg-gold transition-[width]"
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </div>
  );
}
