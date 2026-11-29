import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { backendUrl, forwardedHeaders, relayHeaders } from "./backend";
import { ERR_UNREACHABLE, csrfGuard, errorResponse, jsonResponse } from "./http";
import { setSessionCookies } from "@/lib/auth/cookies";
import type { ApiEnvelope } from "./types/common";
import type { AuthTokensDto, SessionDto } from "./types/auth";

const MAX_BODY_BYTES = 8 * 1024;

/**
 * Forwards a sign-in style call (login, verify-phone, activation) to the backend. On success the tokens go into
 * httpOnly cookies and the browser only receives the user. Errors pass through unchanged.
 */
export async function exchangeForSession(
  req: NextRequest,
  backendPath: string,
): Promise<NextResponse> {
  const blocked = csrfGuard(req);
  if (blocked) return blocked;

  const body = await req.text();
  if (body.length > MAX_BODY_BYTES) {
    return errorResponse({
      status: 413,
      code: "CHL_E0006",
      label: "PAYLOAD_TOO_LARGE",
      key: "payload_too_large",
      message: "Request body is too large",
    });
  }

  let upstream: Response;
  try {
    upstream = await fetch(backendUrl(backendPath), {
      method: "POST",
      headers: forwardedHeaders(req),
      body,
      cache: "no-store",
    });
  } catch {
    return errorResponse(ERR_UNREACHABLE);
  }

  const envelope = (await upstream
    .clone()
    .json()
    .catch(() => null)) as ApiEnvelope<AuthTokensDto> | null;

  if (!upstream.ok || !envelope?.success || !envelope.data?.accessToken) {
    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: relayHeaders(upstream),
    });
  }

  const { user, ...tokens } = envelope.data;
  const response = jsonResponse({
    success: true,
    code: envelope.code,
    message: envelope.message,
    data: { user } satisfies SessionDto,
  });
  setSessionCookies(response, tokens);
  return response;
}
