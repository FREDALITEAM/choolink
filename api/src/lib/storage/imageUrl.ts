// Turns whatever is stored in the database into something a browser can load.
//   "https://..."   -> returned as-is
//   "/uploads/..."  -> local driver path (development), returned as-is
//   "a/b/c.jpg"     -> R2 object key, prefixed with R2_PUBLIC_BASE_URL
//
// Call this on the SERVER and send the resulting URL to the browser, so the frontend needs no
// storage env vars. It has no SDK imports and needs no secrets.
//
// PRIVACY NOTE: URLs built here are public "capability" links (anyone holding the URL can load the image).
// Keys are random UUIDs and unlisted, which is right for meal photos, vendor logos and avatars (all public on the
// marketplace anyway), but never use this for private documents.

export function resolveImageUrl(stored: string | null | undefined): string | null {
  const value = stored?.trim();
  if (!value) return null;

  if (/^https?:\/\//i.test(value) || value.startsWith("/")) return value;

  const base = (process.env.R2_PUBLIC_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (!base) {
    // Don't crash the page; the UI falls back to initials/placeholder.
    console.error(
      `[images] R2_PUBLIC_BASE_URL is not set, cannot build a URL for stored key "${value}"`
    );
    return null;
  }
  return `${base}/${value}`;
}
