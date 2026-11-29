import { Errors } from "@/lib/errors/errors";
import type { PermissionCode } from "./permissions";

export type VendorRole = "OWNER" | "STAFF";
export type VendorStatus = "PENDING_REVIEW" | "CHANGES_REQUESTED" | "VERIFIED" | "REJECTED" | "SUSPENDED";

export interface VendorMembership {
  vendorId: string;
  role: VendorRole;
  status: VendorStatus;
  name: string;
  slug: string;
}

/** The authenticated caller, rebuilt from the database on every request (nothing about authority is trusted from the token). */
export interface Actor {
  userId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  /** True when the person holds at least one active administrator role. */
  isAdmin: boolean;
  roleCodes: readonly string[];
  permissions: ReadonlySet<string>;
  /** Vendor workspaces this person belongs to (as OWNER or STAFF). */
  memberships: readonly VendorMembership[];
  sessionId: string;
}

/** A caller acting for one vendor (picked from memberships by the X-Vendor-Id header or because it is the only one). */
export interface VendorActor extends Actor {
  vendor: VendorMembership;
}

export interface RequestMeta {
  requestId: string;
  ip?: string;
  userAgent?: string;
}

export const can = (actor: Actor, permission: PermissionCode): boolean => actor.permissions.has(permission);
export const canAny = (actor: Actor, perms: readonly PermissionCode[]): boolean => perms.some((p) => actor.permissions.has(p));

export function assertCan(actor: Actor, permission: PermissionCode): void {
  if (!can(actor, permission)) throw Errors.forbidden();
}
export function assertOwner(actor: VendorActor): void {
  if (actor.vendor.role !== "OWNER") throw Errors.forbidden("Only the vendor's owner can do this");
}
export const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();
