import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { ImageStorageAdapter, StoredObject } from "./imageStorage.types";

const UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads");
const PUBLIC_BASE_URL = "/uploads";
const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf",
};

/** Development-only adapter. Resolves a stored path and refuses anything outside the uploads folder. */
function resolveSafe(storedUrl: string): string | null {
  const relative = storedUrl.replace(PUBLIC_BASE_URL, "");
  const fullPath = path.resolve(UPLOAD_ROOT, relative.replace(/^\/+/, ""));
  return fullPath.startsWith(UPLOAD_ROOT + path.sep) ? fullPath : null;
}

export class LocalDiskStorageAdapter implements ImageStorageAdapter {
  async upload(buffer: Buffer, originalName: string, folder = ""): Promise<string> {
    const ext = path.extname(originalName).toLowerCase();
    const filename = `${crypto.randomUUID()}${ext}`;
    const safeFolder = folder.split("/").filter((p) => p && p !== "." && p !== "..").join("/");
    const dir = path.join(UPLOAD_ROOT, safeFolder);

    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, filename), buffer);

    return path.posix.join(PUBLIC_BASE_URL, safeFolder, filename);
  }

  async delete(storedUrl: string): Promise<void> {
    const fullPath = resolveSafe(storedUrl);
    if (!fullPath) return;
    try {
      await fs.unlink(fullPath);
    } catch (err: unknown) {
      if (!(err && typeof err === "object" && "code" in err && err.code === "ENOENT")) throw err;
    }
  }

  async download(storedUrl: string): Promise<StoredObject> {
    const fullPath = resolveSafe(storedUrl);
    if (!fullPath) throw new Error("Invalid storage path");
    const data = await fs.readFile(fullPath);
    return { data, contentType: CONTENT_TYPES[path.extname(fullPath).toLowerCase()] ?? "application/octet-stream" };
  }
}
