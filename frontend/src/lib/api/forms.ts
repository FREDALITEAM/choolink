import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { ApiError } from "./errors";

/** Puts the backend's field-level `details` on the matching form fields. Returns true when anything was placed. */
export function applyApiErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): boolean {
  if (!(error instanceof ApiError)) return false;
  let placed = false;
  for (const detail of error.details) {
    const field = fields.find((name) => name === detail.field);
    if (!field) continue;
    setError(field, { type: "server", message: detail.message });
    placed = true;
  }
  return placed;
}
