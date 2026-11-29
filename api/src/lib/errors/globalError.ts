import { NextResponse } from "next/server";
import { QueryFailedError, OptimisticLockVersionMismatchError } from "typeorm";
import { CustomAppError } from "./customAppError";
import { ErrorCodes, type ErrorCodeDef } from "./errorCodes";
import { env } from "@/config/env";

type ErrorBody = {
  success: false;
  code: string;
  label: string;
  key: string;
  message: string;
  details?: unknown;
  requestId?: string;
};

function build(
  def: ErrorCodeDef,
  key: string,
  message: string,
  status: number,
  requestId?: string,
  details?: unknown,
  headers?: Record<string, string>
): NextResponse {
  const body: ErrorBody = {
    success: false,
    code: def.code,
    label: def.label,
    key,
    message,
    ...(details ? { details } : {}),
    ...(requestId ? { requestId } : {}),
  };
  return NextResponse.json(body, { status, headers });
}

type PgError = QueryFailedError & { code?: string; constraint?: string; detail?: string; table?: string };

/** Errors from the database driver carry the query's bound values; log the message and stack only, never those. */
function loggable(err: unknown): unknown {
  if (err instanceof Error && ("parameters" in err || "query" in err)) return `${err.name}: ${err.message}\n${err.stack ?? ""}`;
  return err;
}

/**
 * The single place where any thrown value becomes an HTTP response.
 * Every error response has the same shape:
 *   { success:false, code, label, key, message, details?, requestId? }
 * Internal details (SQL, stack traces, row values) are logged server-side only.
 */
export function handleError(err: unknown, requestId?: string): NextResponse {
  if (err instanceof CustomAppError) {
    // Expected, caller-caused errors are not logged as errors; 5xx ones are.
    if (err.statusCode >= 500) console.error(`[${requestId ?? "-"}]`, loggable(err));
    return NextResponse.json(
      {
        success: false,
        code: err.errorCode,
        label: err.errorLabel,
        key: err.errorKey,
        message: err.message,
        ...(err.details?.length ? { details: err.details } : {}),
        ...(requestId ? { requestId } : {}),
      } satisfies ErrorBody,
      { status: err.statusCode, headers: err.headers }
    );
  }

  if (err instanceof OptimisticLockVersionMismatchError) {
    return build(ErrorCodes.CONCURRENT_MODIFICATION, "concurrent_modification",
      "This record was changed by someone else. Reload it and try again.", 409, requestId);
  }

  // QueryFailedError extends Error, so it must be checked before the generic fallback.
  if (err instanceof QueryFailedError) {
    const pg = err as PgError;
    switch (pg.code) {
      case "23505": // unique_violation
        return build(ErrorCodes.RECORD_ALREADY_EXISTS, "duplicate_record",
          "A record with these details already exists.", 409, requestId);
      case "23503": // foreign_key_violation
        return build(ErrorCodes.INTEGRITY_CONSTRAINT_VIOLATION, "related_record_conflict",
          "This operation conflicts with related records.", 409, requestId);
      case "23502": // not_null_violation
        return build(ErrorCodes.VALIDATION_FAILED, "required_field_missing",
          "A required field is missing.", 400, requestId);
      case "23514": // check_violation
        return build(ErrorCodes.VALIDATION_FAILED, "constraint_violation",
          "A value does not satisfy the allowed rules.", 400, requestId);
      case "22P02": // invalid_text_representation (bad uuid / enum)
      case "22007": // invalid_datetime_format
      case "22008": // datetime_field_overflow
        return build(ErrorCodes.INVALID_INPUT, "invalid_input", "A value has an invalid format.", 400, requestId);
      case "40001": // serialization_failure
      case "40P01": // deadlock_detected
        return build(ErrorCodes.CONCURRENT_MODIFICATION, "concurrent_modification",
          "The operation conflicted with another request. Please retry.", 409, requestId);
      case "P0001": // raise_exception from our integrity triggers
        console.error(`[${requestId ?? "-"}] integrity trigger rejected a write`, pg.message);
        return build(ErrorCodes.PRECONDITION_FAILED, "precondition_failed",
          "The operation violates a data integrity rule.", 409, requestId);
      default:
        // Never log the error object itself: it carries the query's bound values (phone numbers, names, encrypted fields).
        console.error(`[${requestId ?? "-"}] database error ${pg.code ?? ""} table=${pg.table ?? "-"} constraint=${pg.constraint ?? "-"}: ${pg.message ?? ""}`);
        return build(ErrorCodes.DATABASE_ERROR, "database_error", "A database error occurred.", 500, requestId);
    }
  }

  // Malformed JSON bodies surface as SyntaxError when something calls JSON.parse directly.
  if (err instanceof SyntaxError) {
    return build(ErrorCodes.INVALID_INPUT, "invalid_json", "Request body is not valid JSON.", 400, requestId);
  }

  console.error(`[${requestId ?? "-"}] unexpected error`, loggable(err));
  return build(
    ErrorCodes.INTERNAL_SERVER_ERROR,
    "internal_server_error",
    env.isProd ? "Something went wrong. Please try again later." : `Unexpected error: ${err instanceof Error ? err.message : String(err)}`,
    500,
    requestId
  );
}
