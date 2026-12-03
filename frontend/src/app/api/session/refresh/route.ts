import { NextResponse, type NextRequest } from "next/server";
import { refreshSession } from "@/lib/api/backend";
import {
  csrfGuard,
  ERR_SESSION_EXPIRED,
  ERR_UNREACHABLE,
  errorResponse,
  rateLimitedResponse,
} from "@/lib/api/http";
import { REFRESH_COOKIE, clearSessionCookies, setSessionCookies } from "@/lib/auth/cookies";
import { safeNext } from "@/lib/auth/next-path";

function redirectTo(location: string) {
  return new NextResponse(null, {
    status: 307,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}

/**
 * Server Components cannot set cookies, so the proxy sends a visitor whose access cookie has expired here. We refresh the
 * session and go back to the page they asked for, or to the sign-in page when the session is over.
 */
export async function GET(req: NextRequest) {
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  const toLogin = `/login?next=${encodeURIComponent(next)}`;
  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) return redirectTo(toLogin);

  const result = await refreshSession(refreshToken, req);
  if (result.ok) {
    const response = redirectTo(next);
    setSessionCookies(response, result.tokens);
    return response;
  }
  if ("rateLimited" in result) return rateLimitedResponse(result.retryAfter);
  if (result.network) return errorResponse(ERR_UNREACHABLE);
  const response = redirectTo(toLogin);
  clearSessionCookies(response);
  return response;
}

/** Refreshes an open browser session before its access token expires. */
export async function POST(req: NextRequest) {
  const blocked = csrfGuard(req);
  if (blocked) return blocked;

  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) {
    const response = errorResponse(ERR_SESSION_EXPIRED);
    clearSessionCookies(response);
    return response;
  }

  const result = await refreshSession(refreshToken, req);
  if (result.ok) {
    const response = new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
    setSessionCookies(response, result.tokens);
    return response;
  }
  if ("rateLimited" in result) return rateLimitedResponse(result.retryAfter);
  if (result.network) return errorResponse(ERR_UNREACHABLE);

  const response = errorResponse(ERR_SESSION_EXPIRED);
  clearSessionCookies(response);
  return response;
}
