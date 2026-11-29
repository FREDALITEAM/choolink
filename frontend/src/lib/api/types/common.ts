// mirrors ApiMeta in lib/http/response.ts
export type ApiMeta = {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
};

// mirrors ApiResponse in lib/http/response.ts
export type ApiEnvelope<T = unknown> = {
  success: boolean;
  code: string;
  message: string;
  data?: T;
  meta?: ApiMeta;
};

// mirrors ErrorDetail in lib/errors/customAppError.ts
export type ApiErrorDetail = { field?: string; message: string };

// mirrors ErrorBody in lib/errors/globalError.ts
export type ApiErrorBody = {
  success: false;
  code: string;
  label: string;
  key: string;
  message: string;
  details?: ApiErrorDetail[];
  requestId?: string;
};

export type ApiResult<T> = { data: T; meta?: ApiMeta; message: string };
