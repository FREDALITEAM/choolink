import { BFF_BASE, CLIENT_HEADER } from "./client";
import { apiErrorFromBody, networkError } from "./errors";
import { signalNetwork } from "./signals";
import { browserOffline } from "@/lib/hooks/useOnline";
import type { ApiEnvelope } from "./types/common";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

type Options = {
  /** The form field name the endpoint expects, for example "image". */
  field?: string;
  vendorId?: string;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
};

function send(
  path: string,
  file: File,
  options: Options,
): Promise<{ status: number; text: string; retryAfter: string | null }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BFF_BASE}/${path.replace(/^\/+/, "")}`);
    xhr.setRequestHeader(CLIENT_HEADER, "web");
    xhr.setRequestHeader("Accept", "application/json");
    if (options.vendorId) xhr.setRequestHeader("X-Vendor-Id", options.vendorId);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () =>
      resolve({
        status: xhr.status,
        text: xhr.responseText,
        retryAfter: xhr.getResponseHeader("Retry-After"),
      });
    xhr.onerror = () => {
      signalNetwork(false);
      reject(networkError(!browserOffline()));
    };
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
    options.signal?.addEventListener("abort", () => xhr.abort(), { once: true });

    const form = new FormData();
    form.append(options.field ?? "image", file);
    xhr.send(form);
  });
}

/** Uploads one file through the BFF with progress. Resolves with the API's `data`; rejects with `ApiError`. */
export async function uploadFile<T>(path: string, file: File, options: Options = {}): Promise<T> {
  let result = await send(path, file, options);
  signalNetwork(true);

  const parse = (text: string): unknown => {
    try {
      return text ? JSON.parse(text) : undefined;
    } catch {
      return undefined;
    }
  };

  let body = parse(result.text);
  // The proxy cannot replay a streamed upload after refreshing the session, so it answers token_expired and we send once more.
  if (result.status === 401 && (body as { key?: string } | undefined)?.key === "token_expired") {
    options.onProgress?.(0);
    result = await send(path, file, options);
    body = parse(result.text);
  }

  const envelope = body as ApiEnvelope<T> | undefined;
  if (result.status < 200 || result.status >= 300 || envelope?.success === false) {
    throw apiErrorFromBody(result.status, body, result.retryAfter);
  }
  return envelope?.data as T;
}
