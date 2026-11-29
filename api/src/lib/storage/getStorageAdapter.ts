// Switches storage backend based on STORAGE_DRIVER:
//   STORAGE_DRIVER=local  -> LocalDiskStorageAdapter (writes to /public/uploads; development only)
//   STORAGE_DRIVER=r2     -> R2StorageAdapter (Cloudflare R2, needs R2_* env vars)
//   unset / empty         -> LocalDiskStorageAdapter in development; throws when NODE_ENV=production
//   anything else         -> throws, so a typo can't silently send files to the wrong place
// Picked once and cached for the life of the process; changing STORAGE_DRIVER requires a restart.
import { ImageStorageAdapter } from "./imageStorage.types";
import { LocalDiskStorageAdapter } from "./localDiskStorageAdapter";
import { R2StorageAdapter } from "./r2StorageAdapter";

let adapter: ImageStorageAdapter | null = null;

export function getStorageAdapter(): ImageStorageAdapter {
  if (!adapter) {
    const driver = (process.env.STORAGE_DRIVER ?? "").trim().toLowerCase();

    // Hosted disks are temporary, so never fall back to local disk in production.
    if (driver === "" && process.env.NODE_ENV === "production") {
      throw new Error("STORAGE_DRIVER is not set; refusing to use local disk in production.");
    }

    switch (driver) {
      case "":
      case "local":
        adapter = new LocalDiskStorageAdapter();
        break;
      case "r2":
        adapter = new R2StorageAdapter();
        break;
      default:
        throw new Error(`Unknown STORAGE_DRIVER "${driver}". Use "local" or "r2".`);
    }
  }
  return adapter;
}
