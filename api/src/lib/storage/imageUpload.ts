import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { createWithImages, ImageProcessingError, MEAL_CARD_COMPRESSION, MEAL_PHOTO_COMPRESSION, type ImageCompressionOptions } from "./createWithImages";
import { getStorageAdapter } from "./getStorageAdapter";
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
  if (opts.previousKey) void getStorageAdapter().delete(opts.previousKey).catch((e) => console.error("Failed to delete replaced image", e));
  return result;
}

export function deleteStoredFile(key: string | null | undefined): void {
  if (key) void getStorageAdapter().delete(key).catch((e) => console.error("Failed to delete stored file", e));
}

/**
 * Meal photo: one upload stored twice (full size for the meal page, a small card for the feed), validated and compressed BEFORE
 * anything is uploaded. If `persist` fails, both stored files are deleted again.
 */
export async function saveMealPhoto<T>(opts: {
  file: { buffer: Buffer; originalName: string };
  folder: string;
  persist: (keys: { fullKey: string; cardKey: string }) => Promise<T>;
}): Promise<T> {
  try {
    return await createWithImages(
      [
        { fieldName: "full", buffer: opts.file.buffer, originalName: opts.file.originalName, compress: MEAL_PHOTO_COMPRESSION },
        { fieldName: "card", buffer: opts.file.buffer, originalName: opts.file.originalName, compress: MEAL_CARD_COMPRESSION },
      ],
      (urls) => opts.persist({ fullKey: urls.full, cardKey: urls.card }),
      { folder: opts.folder, maxUploadBytes: MAX_UPLOAD_BYTES }
    );
  } catch (err) {
    if (err instanceof ImageProcessingError) {
      throw appError(ErrorCodes.FILE_INVALID, err.message, err.code === "FILE_TOO_LARGE" ? 413 : 400, err.code.toLowerCase());
    }
    throw err;
  }
}
