import "server-only";
import type { NextResponse } from "next/server";
import type { RefreshedTokensDto } from "@/lib/api/types/auth";
import { ACCESS_EXPIRY_COOKIE } from "./session-cookies";

export const ACCESS_COOKIE = "cl_at";
export const REFRESH_COOKIE = "cl_rt";
/** The vendor workspace the person last chose. The BFF forwards it to the API as `X-Vendor-Id`. */
export const VENDOR_COOKIE = "cl_vendor";

/** Matches REFRESH_TOKEN_TTL_DAYS in the backend (default 30). */
const REFRESH_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** The access cookie expires a little before the token so the proxy refreshes before the backend has to say so. */
const ACCESS_EARLY_SECONDS = 30;

const base = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export function setSessionCookies(response: NextResponse, tokens: RefreshedTokensDto): void {
  response.cookies.set(ACCESS_COOKIE, tokens.accessToken, {
    ...base,
    maxAge: Math.max(tokens.expiresIn - ACCESS_EARLY_SECONDS, 60),
  });
  setAccessExpiryCookie(response, Date.now() + tokens.expiresIn * 1000);
  response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, {
    ...base,
    maxAge: REFRESH_MAX_AGE_SECONDS,
  });
}

export function setAccessExpiryCookie(response: NextResponse, expiresAt: number): void {
  response.cookies.set(ACCESS_EXPIRY_COOKIE, String(expiresAt), {
    ...base,
    httpOnly: false,
    maxAge: REFRESH_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookies(response: NextResponse): void {
  response.cookies.set(ACCESS_COOKIE, "", { ...base, maxAge: 0 });
  response.cookies.set(ACCESS_EXPIRY_COOKIE, "", { ...base, httpOnly: false, maxAge: 0 });
  response.cookies.set(REFRESH_COOKIE, "", { ...base, maxAge: 0 });
  response.cookies.set(VENDOR_COOKIE, "", { ...base, maxAge: 0 });
}

export function setVendorCookie(response: NextResponse, vendorId: string): void {
  response.cookies.set(VENDOR_COOKIE, vendorId, { ...base, maxAge: 365 * 24 * 60 * 60 });
}
