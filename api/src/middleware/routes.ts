import { randomUUID } from "crypto";
import type { NextRequest, NextResponse } from "next/server";
import { handleError } from "@/lib/errors/globalError";
import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { authenticateOptional, authenticateRequest } from "@/lib/auth/authenticate";
import { canAny, type Actor, type RequestMeta, type VendorActor, type VendorMembership } from "@/lib/auth/actor";
import type { PermissionCode } from "@/lib/auth/permissions";
import { enforceRateLimit, RateRules, type RateRule } from "@/lib/rateLimit/rules";
import { getClientIp, readJsonObject, readOptionalJsonObject, readFormData } from "@/lib/http/request";
import { isUuid } from "@/lib/validation/validator";

/* ---------------------------------------------------------------- *
 *  Route wrappers. Every route file exports handlers built with one *
 *  of these functions, so authentication, authorisation, rate       *
 *  limiting, request ids and error formatting are identical          *
 *  everywhere and cannot be forgotten on a new endpoint.             *
 *                                                                    *
 *    publicRoute    – no login (auth, marketplace, payment links)    *
 *    optionalRoute  – no login needed, but a signed-in caller is     *
 *                     recognised (ctx.actor may be null)             *
 *    authedRoute    – any signed-in, active user (customers)         *
 *    vendorRoute    – signed-in member of a vendor; ctx.actor.vendor *
 *    adminRoute     – signed-in administrator with the permissions   *
 * ---------------------------------------------------------------- */

type RouteParams = Promise<Record<string, string>>;
export type NextRouteContext = { params: RouteParams };

export interface BaseContext {
  req: NextRequest;
  params: Record<string, string>;
  query: URLSearchParams;
  meta: RequestMeta;
  /** Validated UUID route parameter (default name: "id"). Throws 400 when malformed. */
  id(name?: string): string;
  /** JSON object body (required, size-capped). */
  body(): Promise<Record<string, unknown>>;
  /** JSON body that may be omitted. */
  optionalBody(): Promise<Record<string, unknown>>;
  /** multipart/form-data body. */
  form(): Promise<FormData>;
  /** Apply an extra rate-limit rule keyed by `identity` (defaults to the actor id or client IP). */
  limit(rule: RateRule, identity?: string): void;
}
export interface PublicContext extends BaseContext { actor: null }
export interface OptionalContext extends BaseContext { actor: Actor | null }
export interface AuthedContext extends BaseContext { actor: Actor }
export interface VendorContext extends BaseContext { actor: VendorActor }

export interface RouteOptions {
  /** Administrator must hold ALL of these permissions. */
  permissions?: readonly PermissionCode[];
  /** Administrator must hold AT LEAST ONE of these permissions. */
  anyPermission?: readonly PermissionCode[];
  /** Vendor routes: only the vendor's OWNER may call it. */
  ownerOnly?: boolean;
  /** Vendor routes: the vendor must be VERIFIED (selling). */
  verifiedVendor?: boolean;
  /** Vendor routes: allow writes while the vendor is SUSPENDED (finishing orders already paid). */
  allowSuspended?: boolean;
  /** Extra rate-limit rules applied before the handler (in addition to the defaults). */
  limits?: readonly RateRule[];
  /** Skip the default write-rate rule (for hot, already-limited endpoints). */
  skipDefaultLimits?: boolean;
}

type Kind = "public" | "optional" | "authed" | "vendor" | "admin";

/** Picks the vendor workspace: the X-Vendor-Id header when sent, otherwise the caller's only membership. */
function pickVendor(actor: Actor, req: NextRequest, method: string, o: RouteOptions): VendorMembership {
  const wanted = req.headers.get("x-vendor-id")?.trim();
  let m: VendorMembership | undefined;
  if (wanted) {
    if (!isUuid(wanted)) throw Errors.badId("X-Vendor-Id");
    m = actor.memberships.find((x) => x.vendorId === wanted);
    if (!m) throw Errors.forbidden("You are not a member of this vendor");
  } else if (actor.memberships.length === 1) {
    m = actor.memberships[0];
  } else if (actor.memberships.length === 0) {
    throw Errors.forbidden("This account has no vendor. Apply to sell on ChooLink first.");
  } else {
    throw appError(ErrorCodes.VENDOR_CONTEXT_REQUIRED, "You belong to several vendors: send the X-Vendor-Id header to choose one.", 400, "vendor_context_required");
  }
  if (o.ownerOnly && m.role !== "OWNER") throw appError(ErrorCodes.VENDOR_OWNER_REQUIRED, "Only the vendor's owner can do this", 403, "vendor_owner_required");
  const isWrite = method !== "GET" && method !== "HEAD";
  if (isWrite && m.status === "REJECTED") throw appError(ErrorCodes.VENDOR_NOT_VERIFIED, "This vendor application was declined", 403, "vendor_rejected");
  if (isWrite && m.status === "SUSPENDED" && !o.allowSuspended) {
    throw appError(ErrorCodes.VENDOR_SUSPENDED, "This vendor is suspended. Please contact ChooLink support.", 403, "vendor_suspended");
  }
  if (o.verifiedVendor && m.status !== "VERIFIED" && !(o.allowSuspended && m.status === "SUSPENDED")) {
    throw appError(ErrorCodes.VENDOR_NOT_VERIFIED, "This vendor is not verified yet", 403, "vendor_not_verified");
  }
  return m;
}

function build<C extends BaseContext>(kind: Kind, options: RouteOptions, handler: (ctx: C) => Promise<Response> | Response) {
  return async (req: NextRequest, nextCtx?: NextRouteContext): Promise<Response> => {
    const requestId = req.headers.get("x-request-id")?.slice(0, 64) || randomUUID();
    let response: Response;
    try {
      const ip = getClientIp(req);
      const meta: RequestMeta = { requestId, ip, userAgent: req.headers.get("user-agent")?.slice(0, 512) ?? undefined };
      const params = nextCtx?.params ? await nextCtx.params : {};
      const isWrite = req.method !== "GET" && req.method !== "HEAD";

      // 1. Cheap IP-level throttle first, so unauthenticated floods never reach the database.
      if ((kind === "public" || kind === "optional") && !options.skipDefaultLimits) enforceRateLimit(RateRules.PUBLIC_DEFAULT, ip);

      // 2. Authentication + authorisation (one DB round trip).
      let actor: Actor | VendorActor | null = null;
      if (kind === "optional") {
        actor = await authenticateOptional(req);
      } else if (kind !== "public") {
        actor = await authenticateRequest(req);
        if (kind === "admin") {
          if (!actor.isAdmin) throw Errors.forbidden("This action is only available to ChooLink administrators");
          if (options.permissions?.some((p) => !actor!.permissions.has(p))) throw Errors.forbidden();
          if (options.anyPermission && !canAny(actor, options.anyPermission)) throw Errors.forbidden();
        }
        if (kind === "vendor") actor = { ...actor, vendor: pickVendor(actor, req, req.method, options) } as VendorActor;

        if (!options.skipDefaultLimits) {
          enforceRateLimit(RateRules.AUTHED_DEFAULT, actor.userId);
          if (isWrite) enforceRateLimit(RateRules.AUTHED_WRITE, actor.userId);
        }
      }
      for (const rule of options.limits ?? []) enforceRateLimit(rule, actor?.userId ?? ip);

      const ctx = {
        req,
        params,
        query: req.nextUrl.searchParams,
        meta,
        actor,
        id(name = "id") {
          const v = params[name];
          if (!isUuid(v)) throw Errors.badId(name);
          return v;
        },
        body: () => readJsonObject(req),
        optionalBody: () => readOptionalJsonObject(req),
        form: () => readFormData(req),
        limit(rule: RateRule, identity?: string) { enforceRateLimit(rule, identity ?? actor?.userId ?? ip); },
      } as unknown as C;

      response = await handler(ctx);
    } catch (error) {
      response = handleError(error, requestId);
    }
    response.headers.set("X-Request-Id", requestId);
    return response as NextResponse;
  };
}

export const publicRoute = (options: RouteOptions, handler: (ctx: PublicContext) => Promise<Response> | Response) =>
  build<PublicContext>("public", options, handler);
export const optionalRoute = (options: RouteOptions, handler: (ctx: OptionalContext) => Promise<Response> | Response) =>
  build<OptionalContext>("optional", options, handler);
export const authedRoute = (options: RouteOptions, handler: (ctx: AuthedContext) => Promise<Response> | Response) =>
  build<AuthedContext>("authed", options, handler);
export const vendorRoute = (options: RouteOptions, handler: (ctx: VendorContext) => Promise<Response> | Response) =>
  build<VendorContext>("vendor", options, handler);
export const adminRoute = (options: RouteOptions, handler: (ctx: AuthedContext) => Promise<Response> | Response) =>
  build<AuthedContext>("admin", options, handler);
