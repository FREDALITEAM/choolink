import { NextResponse, type NextRequest } from "next/server";
import { refreshSession } from "@/lib/api/backend";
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

  const result = await refreshSession(refreshToken);
  if (result.ok) {
    const response = redirectTo(next);
    setSessionCookies(response, result.tokens);
    return response;
  }
  const response = redirectTo(toLogin);
  if (!result.network) clearSessionCookies(response);
  return response;
}
