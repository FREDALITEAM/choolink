import { NextResponse } from "next/server";
import { SuccessCodes } from "./successCodes";

export type ApiMeta = {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
};

export type ApiResponse<T = unknown> = {
  success: boolean;
  code: string;
  message: string;
  data?: T;
  meta?: ApiMeta;
};

export function customResponse<T>(
  code: string,
  message: string,
  status: number,
  data?: T,
  meta?: ApiMeta,
  headers?: Record<string, string>
) {
  return NextResponse.json<ApiResponse<T>>(
    {
      success: status < 400,
      code,
      message,
      ...(data !== undefined && { data }),
      ...(meta && { meta }),
    },
    { status, headers }
  );
}

/** Convenience wrappers so controllers do not repeat code/status pairs. */
export const respond = {
  ok<T>(data?: T, message: string = SuccessCodes.RECORD_FETCHED.message, meta?: ApiMeta) {
    return customResponse(SuccessCodes.RECORD_FETCHED.code, message, 200, data, meta);
  },
  list<T>(items: T[], meta: ApiMeta, message: string = SuccessCodes.RECORD_FETCHED.message) {
    return customResponse(SuccessCodes.RECORD_FETCHED.code, message, 200, items, meta);
  },
  created<T>(data: T, message: string = "Created successfully") {
    return customResponse(SuccessCodes.RECORD_CREATED.code, message, 201, data);
  },
  updated<T>(data?: T, message: string = "Updated successfully") {
    return customResponse(SuccessCodes.RECORD_UPDATED.code, message, 200, data);
  },
  deleted(message: string = "Deleted successfully") {
    return customResponse(SuccessCodes.RECORD_DELETED.code, message, 200);
  },
  accepted(message: string = SuccessCodes.ACTION_ACCEPTED.message, data?: unknown) {
    return customResponse(SuccessCodes.ACTION_ACCEPTED.code, message, 202, data);
  },
};
