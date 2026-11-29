import { NextResponse, type NextRequest } from "next/server";
import { callBackend, toNextResponse } from "@/lib/api/backend";

/**
 * The signed-in person, or `data: null` for a visitor. Being signed out is a normal answer here, not an error, so it is
 * a 200 (a 401 would show as a failed request in every visitor's console); stale session cookies are still cleared.
 */
export async function GET(req: NextRequest) {
  const outcome = await callBackend(req, { method: "GET", path: "auth/me" });
  if (outcome.response.status !== 401) return toNextResponse(outcome);
  return toNextResponse({
    ...outcome,
    response: NextResponse.json(
      { success: true, code: "SIGNED_OUT", message: "Not signed in", data: null },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    ),
  });
}
