export type ErrorDetail = { field?: string; message: string };

export class CustomAppError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;
  public readonly errorLabel: string;
  public readonly errorKey: string;
  /** Optional machine-readable extras (field-level validation errors etc.). Never put secrets here. */
  public readonly details?: ErrorDetail[];
  /** Extra response headers (e.g. Retry-After). */
  public readonly headers?: Record<string, string>;

  constructor(
    message: string,
    statusCode: number,
    errorCode: string,
    errorLabel: string,
    errorKey: string,
    details?: ErrorDetail[],
    headers?: Record<string, string>
  ) {
    super(message);
    this.name = "CustomAppError";
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.errorLabel = errorLabel;
    this.errorKey = errorKey;
    this.details = details;
    this.headers = headers;

    Error.captureStackTrace(this, this.constructor);
  }
}
