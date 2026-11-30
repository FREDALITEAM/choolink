"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { MAX_UPLOAD_BYTES, uploadFile } from "@/lib/api/upload";
import type { ImageDto } from "@/lib/api/types/marketplace";
import { cn } from "@/lib/utils";
import { FoodImage } from "./FoodImage";

type Pending = { key: number; name: string; preview: string; progress: number; error?: string };

type Props = {
  images: readonly ImageDto[];
  /** BFF path that accepts the file, for example `vendor/meals/{id}/images`. */
  uploadPath: string;
  field?: string;
  vendorId?: string;
  max?: number;
  /** Called with the API's `data` after each confirmed upload. Update `images` from it. */
  onUploaded: (data: unknown) => void;
  onRemove?: (image: ImageDto) => void;
  /** Called with the new order of image ids. Leave out when order does not matter. */
  onReorder?: (ids: string[]) => void;
  /** Text for the file picker button. */
  chooseLabel?: string;
  /** Use a compact control when a separate visual preview is shown nearby. */
  compact?: boolean;
  /** Show Edit, Replace, and Remove actions for a full compact uploader. */
  editActions?: boolean;
  /** Name used to distinguish edit actions, for example "logo" or "cover photo". */
  editLabel?: string;
  label?: string;
  className?: string;
};

let nextKey = 1;
const MB = 1024 * 1024;

export function ImageUploader({
  images,
  uploadPath,
  field = "image",
  vendorId,
  max = 5,
  onUploaded,
  onRemove,
  onReorder,
  chooseLabel = "Choose photos",
  compact = false,
  editActions = false,
  editLabel = "photo",
  label = "Photos",
  className,
}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const previews = useRef(new Map<number, string>());
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [editActionsOpen, setEditActionsOpen] = useState(false);

  const room = max - images.length - pending.filter((p) => !p.error).length;

  useEffect(
    () => () => {
      for (const preview of previews.current.values()) URL.revokeObjectURL(preview);
      previews.current.clear();
    },
    [],
  );

  function revokePreview(key: number) {
    const preview = previews.current.get(key);
    if (!preview) return;
    URL.revokeObjectURL(preview);
    previews.current.delete(key);
  }

  function patch(key: number, change: Partial<Pending>) {
    setPending((list) => list.map((p) => (p.key === key ? { ...p, ...change } : p)));
  }

  async function start(file: File, replacePending = false) {
    if (replacePending) {
      pending.forEach((item) => revokePreview(item.key));
      setPending((list) => list.map((item) => ({ ...item, preview: "" })));
    }
    const key = nextKey++;
    const preview = URL.createObjectURL(file);
    previews.current.set(key, preview);
    setPending((list) => [...list, { key, name: file.name, preview, progress: 0 }]);

    if (!file.type.startsWith("image/")) {
      revokePreview(key);
      return patch(key, { preview: "", error: "Choose an image file." });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      revokePreview(key);
      return patch(key, {
        preview: "",
        error: `That photo is ${(file.size / MB).toFixed(1)} MB. The limit is ${MAX_UPLOAD_BYTES / MB} MB.`,
      });
    }
    try {
      const data = await uploadFile<unknown>(uploadPath, file, {
        field,
        vendorId,
        onProgress: (progress) => patch(key, { progress }),
      });
      onUploaded(data);
      revokePreview(key);
      setPending((list) => list.filter((p) => p.key !== key));
    } catch (error) {
      patch(key, { error: error instanceof ApiError ? error.message : errorMessage(error) });
    }
  }

  function addFiles(files: FileList | null) {
    if (!files) return;
    [...files].slice(0, Math.max(room, 0)).forEach((file) => void start(file));
  }

  function dismiss(item: Pending) {
    revokePreview(item.key);
    setPending((list) => list.filter((p) => p.key !== item.key));
  }

  function move(id: string, offset: -1 | 1) {
    const ids = images.map((i) => i.id);
    const from = ids.indexOf(id);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    onReorder?.(ids);
  }

  function dropOn(targetId: string) {
    if (!dragId || dragId === targetId) return;
    const ids = images.map((i) => i.id).filter((id) => id !== dragId);
    ids.splice(ids.indexOf(targetId), 0, dragId);
    onReorder?.(ids);
    setDragId(null);
  }

  function onZoneDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {room > 0 ? (
        <div
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes("Files")) {
              event.preventDefault();
              setDragging(true);
            }
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onZoneDrop}
          className={cn(
            "rounded-xl border-2 border-dashed transition-colors",
            compact
              ? "flex flex-wrap items-center justify-between gap-3 p-3"
              : "flex flex-col items-center gap-3 p-5 text-center",
            dragging ? "border-navy bg-navy-50" : "border-line bg-white",
          )}
        >
          <div className={cn("flex items-center gap-3", compact && "min-w-0 flex-1")}>
            <ImagePlus
              size={compact ? 20 : 28}
              strokeWidth={1.75}
              aria-hidden
              className="shrink-0 text-navy"
            />
            <p className="text-left text-[15px] leading-[22px] text-ink">
              <span className="font-semibold text-navy">{label}</span>
              <span className="block text-[13px] leading-[18px] font-medium text-ink-muted">
                {compact
                  ? `Drop a file or choose one · ${MAX_UPLOAD_BYTES / MB} MB max`
                  : `Drag photos here or choose them. Up to ${max}, ${MAX_UPLOAD_BYTES / MB} MB each.`}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => fileInput.current?.click()}
              className={cn(compact && "shrink-0")}
            >
              {chooseLabel}
            </Button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = "";
            }}
          />
        </div>
      ) : (
        <div
          className={cn(
            "flex items-center justify-between gap-3 text-[13px] leading-[18px] font-medium text-ink-muted",
            compact && "rounded-xl border border-line bg-navy-50/60 p-3",
          )}
        >
          {compact && editActions && images[0] ? null : (
            <span>
              Up to {max} {max === 1 ? "photo" : "photos"}
            </span>
          )}
          {compact && onRemove && images[0] && editActions ? (
            editActionsOpen ? (
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    replaceInput.current?.click();
                  }}
                  className="text-[13px]"
                >
                  Replace
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    onRemove(images[0]);
                    setEditActionsOpen(false);
                  }}
                  className="text-[13px] text-danger hover:bg-danger/5"
                >
                  Remove
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Edit ${editLabel}`}
                aria-expanded={editActionsOpen}
                onClick={() => setEditActionsOpen(true)}
                className="shrink-0 text-[13px] text-navy"
              >
                Edit {editLabel}
              </Button>
            )
          ) : null}
        </div>
      )}
      {compact && editActions && images.length > 0 && editActionsOpen ? (
        <input
          ref={replaceInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              setEditActionsOpen(false);
              void start(file, true);
            }
            event.target.value = "";
          }}
        />
      ) : null}

      {(!compact && images.length > 0) || pending.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {!compact
            ? images.map((image, index) => (
                <li
                  key={image.id}
                  draggable={Boolean(onReorder)}
                  onDragStart={() => setDragId(image.id)}
                  onDragOver={(event) => dragId && event.preventDefault()}
                  onDrop={() => dropOn(image.id)}
                  className={cn("flex flex-col gap-2", dragId === image.id && "opacity-50")}
                >
                  <div className="relative aspect-square overflow-hidden rounded-xl bg-navy-50">
                    <FoodImage
                      src={image.cardUrl ?? image.url}
                      alt={`Photo ${index + 1}`}
                      sizes="200px"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    {onReorder ? (
                      <div className="flex">
                        <IconButton
                          label={`Move photo ${index + 1} earlier`}
                          size="sm"
                          disabled={index === 0}
                          onClick={() => move(image.id, -1)}
                        >
                          <ArrowUp size={18} strokeWidth={1.75} aria-hidden />
                        </IconButton>
                        <IconButton
                          label={`Move photo ${index + 1} later`}
                          size="sm"
                          disabled={index === images.length - 1}
                          onClick={() => move(image.id, 1)}
                        >
                          <ArrowDown size={18} strokeWidth={1.75} aria-hidden />
                        </IconButton>
                      </div>
                    ) : (
                      <span />
                    )}
                    {onRemove ? (
                      <IconButton
                        label={`Remove photo ${index + 1}`}
                        size="sm"
                        onClick={() => onRemove(image)}
                      >
                        <Trash2 size={18} strokeWidth={1.75} aria-hidden className="text-danger" />
                      </IconButton>
                    ) : null}
                  </div>
                </li>
              ))
            : null}
          {pending.map((item) => (
            <li key={item.key} className="flex flex-col gap-2">
              <div className="relative aspect-square overflow-hidden rounded-xl bg-navy-50">
                {item.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a local blob preview cannot go through next/image
                  <img
                    src={item.preview}
                    alt=""
                    className={cn("size-full object-cover", !item.error && "opacity-60")}
                  />
                ) : null}
                {!item.error ? (
                  <div
                    role="progressbar"
                    aria-label={`Uploading ${item.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(item.progress * 100)}
                    className="absolute inset-x-2 bottom-2 h-2 overflow-hidden rounded-full bg-white/80"
                  >
                    <div
                      className="h-full bg-gold transition-[width]"
                      style={{ width: `${Math.round(item.progress * 100)}%` }}
                    />
                  </div>
                ) : null}
              </div>
              {item.error ? (
                <div role="alert" className="flex items-start justify-between gap-2">
                  <p className="text-[13px] leading-[18px] font-medium text-danger">{item.error}</p>
                  <IconButton
                    label={`Dismiss error for ${item.name}`}
                    size="sm"
                    onClick={() => dismiss(item)}
                  >
                    <Trash2 size={18} strokeWidth={1.75} aria-hidden />
                  </IconButton>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
