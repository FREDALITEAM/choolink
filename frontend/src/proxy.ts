import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/checkout",
  "/orders",
  "/account",
  "/notifications",
  "/thank-yous",
  "/vendor",
  "/admin",
];
// Public pages under a protected prefix. Everything outside PROTECTED_PREFIXES (e.g. /verify-email, opened from an e-mail
// while signed out, and /pay/…) is public already and never reaches the check below.
const PUBLIC_EXCEPTIONS = ["/admin/activate"];

const matches = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/**
 * Optimistic gate: looks only at whether the session cookies exist. The real checks happen in the layouts and in the API.
 * A visitor with a refresh cookie but no access cookie (it lasts about 15 minutes) is sent through /api/session/refresh,
 * because a Server Component cannot set cookies.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!PROTECTED_PREFIXES.some((p) => matches(pathname, p))) return NextResponse.next();
  if (PUBLIC_EXCEPTIONS.some((p) => matches(pathname, p))) return NextResponse.next();

  if (request.cookies.has("cl_at")) return NextResponse.next();

  const next = encodeURIComponent(pathname + search);
  const target = request.cookies.has("cl_rt")
    ? `/api/session/refresh?next=${next}`
    : `/login?next=${next}`;
  return NextResponse.redirect(new URL(target, request.url));
}

export const config = {
  matcher: [
    "/checkout/:path*",
    "/orders/:path*",
    "/account/:path*",
    "/notifications/:path*",
    "/thank-yous/:path*",
    "/vendor/:path*",
    "/admin/:path*",
  ],
};
