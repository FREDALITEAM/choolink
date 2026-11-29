import { CustomAppError, type ErrorDetail } from "./customAppError";
import { ErrorCodes, type ErrorCodeDef } from "./errorCodes";

/** Builds a CustomAppError from a registry entry. The error "key" defaults to the lower-cased label. */
export function appError(
  def: ErrorCodeDef,
  message: string,
  status: number,
  key?: string,
  details?: ErrorDetail[],
  headers?: Record<string, string>
): CustomAppError {
  return new CustomAppError(message, status, def.code, def.label, key ?? def.label.toLowerCase(), details, headers);
}

const snake = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");

/**
 * Short factory helpers used by services/controllers:  `throw Errors.notFound("Student")`.
 * Every helper returns an error, so call sites read `throw Errors.x(...)` and TypeScript
 * knows control flow ends there.
 */
export const Errors = {
  validation(details: ErrorDetail[], message = "Some fields are invalid"): CustomAppError {
    return appError(ErrorCodes.VALIDATION_FAILED, message, 400, "validation_failed", details);
  },
  invalidInput(message: string): CustomAppError {
    return appError(ErrorCodes.INVALID_INPUT, message, 400, "invalid_input");
  },
  emptyRequest(message = "Request body is required"): CustomAppError {
    return appError(ErrorCodes.EMPTY_REQUEST, message, 400, "empty_request");
  },
  badId(name = "id"): CustomAppError {
    return appError(ErrorCodes.ID_REQUIRED, `A valid ${name} is required`, 400, "bad_request");
  },
  payloadTooLarge(message = "Request body is too large"): CustomAppError {
    return appError(ErrorCodes.PAYLOAD_TOO_LARGE, message, 413, "payload_too_large");
  },
  unsupportedMedia(message: string): CustomAppError {
    return appError(ErrorCodes.UNSUPPORTED_MEDIA_TYPE, message, 415, "unsupported_media_type");
  },
  /** 404 is also returned for rows that belong to someone else (another customer's order, another vendor's meal), so ids cannot be probed. */
  notFound(resource: string): CustomAppError {
    return appError(ErrorCodes.RESOURCE_NOT_FOUND, `${resource} not found`, 404, `${snake(resource)}_not_found`);
  },
  conflict(def: ErrorCodeDef, message: string, key?: string): CustomAppError {
    return appError(def, message, 409, key);
  },
  exists(resource: string, message?: string): CustomAppError {
    return appError(ErrorCodes.RECORD_ALREADY_EXISTS, message ?? `${resource} already exists`, 409, `${snake(resource)}_already_exists`);
  },
  invalidState(message: string, def: ErrorCodeDef = ErrorCodes.INVALID_STATE): CustomAppError {
    return appError(def, message, 409);
  },
  dependency(message: string): CustomAppError {
    return appError(ErrorCodes.DEPENDENCY_EXISTS, message, 409, "dependency_exists");
  },
  unauthorized(message = "Authentication required"): CustomAppError {
    return appError(ErrorCodes.UNAUTHORIZED_ACCESS, message, 401, "unauthorized");
  },
  invalidToken(message = "Invalid or expired token"): CustomAppError {
    return appError(ErrorCodes.INVALID_TOKEN, message, 401, "invalid_token");
  },
  invalidCredentials(): CustomAppError {
    return appError(ErrorCodes.INVALID_CREDENTIALS, "Incorrect email or password", 401, "invalid_credentials");
  },
  forbidden(message = "You do not have permission to perform this action"): CustomAppError {
    return appError(ErrorCodes.PERMISSION_DENIED, message, 403, "forbidden");
  },
  tooManyRequests(retryAfterSeconds: number, message = "Too many requests. Please try again later."): CustomAppError {
    return appError(ErrorCodes.RATE_LIMIT_EXCEEDED, message, 429, "rate_limited", undefined, {
      "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))),
    });
  },
  unavailable(message = "Service temporarily unavailable"): CustomAppError {
    return appError(ErrorCodes.SERVICE_UNAVAILABLE, message, 503, "service_unavailable");
  },
  misconfigured(message: string): CustomAppError {
    return appError(ErrorCodes.CONFIGURATION_ERROR, message, 500, "configuration_error");
  },
};
