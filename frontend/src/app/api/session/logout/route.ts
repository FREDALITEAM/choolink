import type { NextRequest } from "next/server";
import { callBackend } from "@/lib/api/backend";
import { csrfGuard, jsonResponse } from "@/lib/api/http";
import { clearSessionCookies } from "@/lib/auth/cookies";

export async function POST(req: NextRequest) {
  const blocked = csrfGuard(req);
  if (blocked) return blocked;

  // Best effort: revoke the session on the backend. The cookies are cleared whatever the answer.
  await callBackend(req, { method: "POST", path: "auth/logout" }).catch(() => null);

  const response = jsonResponse({ success: true, code: "CHL_S2000", message: "Signed out" });
  clearSessionCookies(response);
  return response;
}
