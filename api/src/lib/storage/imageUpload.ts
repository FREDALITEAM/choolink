import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { createWithImages, ImageProcessingError, MEAL_PHOTO_COMPRESSION, type ImageCompressionOptions } from "./createWithImages";
import { getDataSource } from "@/database/data-source";
import { queueStorageDelete, flushStorageDeletesSoon } from "./deleteQueue";
import { MAX_UPLOAD_BYTES } from "@/lib/http/request";

/** Pulls one uploaded file out of multipart form data, with size/type checks that run BEFORE any processing. */
export async function readUploadedFile(form: FormData, field: string): Promise<{ buffer: Buffer; originalName: string; mimeType: string }> {
  const file = form.get(field);
  if (!(file instanceof File)) throw Errors.validation([{ field, message: `${field} file is required` }]);
  if (file.size === 0) throw appError(ErrorCodes.FILE_INVALID, "The uploaded file is empty", 400, "file_empty");
  if (file.size > MAX_UPLOAD_BYTES) throw Errors.payloadTooLarge(`File must be ${MAX_UPLOAD_BYTES / 1024 / 1024} MB or smaller`);
  return { buffer: Buffer.from(await file.arrayBuffer()), originalName: file.name || "upload", mimeType: file.type };
}

/**
 * Validates + compresses an image, uploads it, then runs `persist(storedKey)`. If persisting fails the new upload
 * is deleted again. The previous object (if any) is removed AFTER the new one is safely saved.
 */
export async function saveImage<T>(opts: {
  file: { buffer: Buffer; originalName: string };
  folder: string;
  compress: ImageCompressionOptions;
  previousKey?: string | null;
  persist: (storedKey: string) => Promise<T>;
}): Promise<T> {
  let result: T;
  try {
    result = await createWithImages(
      { fieldName: "image", buffer: opts.file.buffer, originalName: opts.file.originalName, compress: opts.compress },
      (urls) => opts.persist(urls.image),
      { folder: opts.folder, maxUploadBytes: MAX_UPLOAD_BYTES }
    );
  } catch (err) {
    if (err instanceof ImageProcessingError) {
      throw appError(ErrorCodes.FILE_INVALID, err.message, err.code === "FILE_TOO_LARGE" ? 413 : 400, err.code.toLowerCase());
    }
    throw err;
  }
  await eraseReplaced(opts.previousKey, "image_replaced");
  return result;
}

/** Records the erase in the retrying queue (so a storage hiccup can never leave the old file behind for good), then tries once now. */
async function eraseReplaced(key: string | null | undefined, reason: string): Promise<void> {
  if (!key) return;
  try {
    const db = await getDataSource();
    await queueStorageDelete(db.manager, [key], reason);
    flushStorageDeletesSoon();
  } catch (e) {
    console.error("Failed to queue erase of replaced image", e instanceof Error ? e.message : e);
  }
}

export function deleteStoredFile(key: string | null | undefined): void {
  void eraseReplaced(key, "image_removed");
}

/**
 * Meal photo: validated and compressed BEFORE anything is uploaded, then stored as exactly ONE object. `persist` receives its key
 * (the same key serves the meal page and the feed card). If `persist` fails the stored file is deleted again.
 */
export async function saveMealPhoto<T>(opts: {
  file: { buffer: Buffer; originalName: string };
  folder: string;
  persist: (key: string) => Promise<T>;
}): Promise<T> {
  try {
    return await createWithImages(
      { fieldName: "photo", buffer: opts.file.buffer, originalName: opts.file.originalName, compress: MEAL_PHOTO_COMPRESSION },
      (urls) => opts.persist(urls.photo),
      { folder: opts.folder, maxUploadBytes: MAX_UPLOAD_BYTES }
    );
  } catch (err) {
    if (err instanceof ImageProcessingError) {
      throw appError(ErrorCodes.FILE_INVALID, err.message, err.code === "FILE_TOO_LARGE" ? 413 : 400, err.code.toLowerCase());
    }
    throw err;
  }
}
