import type { NextRequest } from "next/server";
import { csrfGuard, errorResponse, jsonResponse } from "@/lib/api/http";
import { setVendorCookie } from "@/lib/auth/cookies";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Remembers which vendor workspace the person is working in. The API still checks membership on every call. */
export async function POST(req: NextRequest) {
  const blocked = csrfGuard(req);
  if (blocked) return blocked;

  const body = (await req.json().catch(() => null)) as { vendorId?: unknown } | null;
  if (typeof body?.vendorId !== "string" || !UUID.test(body.vendorId)) {
    return errorResponse({
      status: 400,
      code: "CHL_E0005",
      label: "ID_REQUIRED",
      key: "bad_request",
      message: "A valid vendorId is required",
    });
  }
  const response = jsonResponse({ success: true, code: "CHL_S2000", message: "Workspace chosen" });
  setVendorCookie(response, body.vendorId);
  return response;
}
