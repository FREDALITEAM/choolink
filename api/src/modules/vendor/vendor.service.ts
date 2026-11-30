import type { EntityManager } from "typeorm";
import { PolicyService } from "@/modules/policy/policy.service";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import type { Actor, RequestMeta, VendorActor } from "@/lib/auth/actor";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { encryptField, decryptField, fieldCryptoReady } from "@/lib/security/fieldCrypto";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { saveImage, deleteStoredFile } from "@/lib/storage/imageUpload";
import { COVER_COMPRESSION, LOGO_COMPRESSION } from "@/lib/storage/createWithImages";
import { queueStorageDelete } from "@/lib/storage/deleteQueue";
import { PaystackApiError, PaystackClient, createSubaccount, listBanks, updateSubaccount } from "@/lib/paystack";
import { adminIdsWith, dispatchAfterCommit, notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { Permission } from "@/lib/auth/permissions";
import { storeState, type HourRange } from "@/utils/helpers/storeHours";
import { slugify, slugWithSuffix } from "@/utils/helpers/slug";

export interface VendorRow {
  id: string; slug: string; name: string; description: string | null; phone: string; email: string | null; logo_key: string | null; cover_key: string | null;
  region: string; town: string; area: string; landmark: string | null; address_line: string | null; digital_address: string | null;
  latitude: string | null; longitude: string | null; status: string; review_note: string | null; reviewed_at: Date | null; verified_at: Date | null;
  owner_full_name: string; ghana_card_last4: string | null; business_registration_number: string | null;
  payout_method: string | null; payout_bank_code: string | null; payout_bank_name: string | null; payout_account_enc: string | null; payout_account_last4: string | null;
  payout_account_name: string | null; paystack_subaccount_code: string | null; payout_status: string; payout_error: string | null;
  commission_rate_bps_override: number | null; manual_status: string; accepting_orders: boolean; pickup_enabled: boolean; delivery_enabled: boolean;
  pickup_instructions: string | null; avg_prep_minutes: number; refund_policy_version: number | null; refund_policy_accepted_at: Date | null;
  debt_since: Date | null; debt_hold_at: Date | null; debt_hold_reason: string | null;
  new_order_sms: boolean; new_order_sms_blocked_at: Date | null; new_order_sms_blocked_reason: string | null; created_at: Date; updated_at: Date;
}

export interface ZoneRow { id: string; name: string; description: string | null; fee_pesewas: number; min_order_pesewas: number; is_active: boolean; sort_order: number }

export const zoneDto = (z: ZoneRow) => ({
  id: z.id, name: z.name, description: z.description, feeGhs: pesewasToGhs(z.fee_pesewas), minOrderGhs: pesewasToGhs(z.min_order_pesewas), isActive: z.is_active, sortOrder: z.sort_order,
});
export const hoursDto = (h: HourRange[]) => h.map((r) => ({ dayOfWeek: Number(r.day_of_week), opensAt: String(r.opens_at).slice(0, 5), closesAt: String(r.closes_at).slice(0, 5) }));

/** Public storefront fields (what customers see). Contact phone is shown so customers can call about their order. */
export function publicVendorDto(v: VendorRow, hours: HourRange[]) {
  const state = storeState(v, hours);
  return {
    id: v.id, slug: v.slug, name: v.name, description: v.description, phone: v.phone, logoUrl: resolveImageUrl(v.logo_key), coverUrl: resolveImageUrl(v.cover_key),
    location: { region: v.region, town: v.town, area: v.area, landmark: v.landmark, addressLine: v.address_line, digitalAddress: v.digital_address,
      latitude: v.latitude === null ? null : Number(v.latitude), longitude: v.longitude === null ? null : Number(v.longitude) },
    pickupEnabled: v.pickup_enabled, deliveryEnabled: v.delivery_enabled, pickupInstructions: v.pickup_instructions, avgPrepMinutes: v.avg_prep_minutes,
    isOpen: state.isOpen, canOrder: state.canOrder, availability: state.reason, hours: hoursDto(hours),
  };
}

/** Everything the vendor's own dashboard needs (payout numbers are masked; secrets never leave the server). */
export function privateVendorDto(v: VendorRow, hours: HourRange[], zones: ZoneRow[]) {
  return {
    ...publicVendorDto(v, hours),
    email: v.email, status: v.status, reviewNote: v.review_note, reviewedAt: v.reviewed_at, verifiedAt: v.verified_at,
    ownerFullName: v.owner_full_name, ghanaCardLast4: v.ghana_card_last4, businessRegistrationNumber: v.business_registration_number,
    manualStatus: v.manual_status, acceptingOrders: v.accepting_orders,
    refundPolicyAcceptedVersion: v.refund_policy_version, refundPolicyAcceptedAt: v.refund_policy_accepted_at,
    debtHold: v.debt_hold_at ? { since: v.debt_hold_at, reason: v.debt_hold_reason } : null,
    orderSms: { enabled: v.new_order_sms, blockedByChooLink: !!v.new_order_sms_blocked_at, blockedReason: v.new_order_sms_blocked_reason, blockedAt: v.new_order_sms_blocked_at },
    payout: {
      method: v.payout_method, bankCode: v.payout_bank_code, bankName: v.payout_bank_name, accountLast4: v.payout_account_last4, accountName: v.payout_account_name,
      status: v.payout_status, error: v.payout_error, ready: v.payout_status === "ACTIVE",
    },
    deliveryZones: zones.map(zoneDto),
    createdAt: v.created_at, updatedAt: v.updated_at,
  };
}

export async function loadVendor(m: EntityManager | Awaited<ReturnType<typeof getDataSource>>, vendorId: string, lock = false): Promise<VendorRow> {
  const v = rowsOf<VendorRow>(await m.query(`SELECT * FROM vendors WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [vendorId]))[0];
  if (!v) throw Errors.notFound("Vendor");
  return v;
}
export async function loadHours(m: EntityManager | Awaited<ReturnType<typeof getDataSource>>, vendorId: string): Promise<HourRange[]> {
  return (await m.query(`SELECT day_of_week, opens_at::text, closes_at::text FROM vendor_hours WHERE vendor_id = $1 ORDER BY day_of_week, opens_at`, [vendorId])) as HourRange[];
}
async function loadZones(m: EntityManager | Awaited<ReturnType<typeof getDataSource>>, vendorId: string, activeOnly = false): Promise<ZoneRow[]> {
  return (await m.query(`SELECT * FROM delivery_zones WHERE vendor_id = $1 ${activeOnly ? "AND is_active" : ""} ORDER BY sort_order, name`, [vendorId])) as ZoneRow[];
}

export interface VendorProfileInput {
  name?: string; description?: string | null; phone?: string; email?: string | null;
  region?: string; town?: string; area?: string; landmark?: string | null; addressLine?: string | null; digitalAddress?: string | null;
  latitude?: number | null; longitude?: number | null;
  pickupEnabled?: boolean; deliveryEnabled?: boolean; pickupInstructions?: string | null; avgPrepMinutes?: number;
}
export interface PayoutInput { method: "MOBILE_MONEY" | "BANK"; bankCode: string; bankName: string; accountNumber: string; accountName: string }

const paystack = () => new PaystackClient({ secretKey: env.paystackSecretKey, baseUrl: env.paystackBaseUrl });
export const paymentsConfigured = () => env.paystackSecretKey.length > 0;

function requireCrypto() {
  if (!fieldCryptoReady()) throw Errors.misconfigured("DATA_ENCRYPTION_KEY is not set: vendor identity and payout details cannot be stored safely. Run `npm run keys:data`.");
}

const PROFILE_COLUMNS: [keyof VendorProfileInput, string][] = [
  ["name", "name"], ["description", "description"], ["phone", "phone"], ["email", "email"], ["region", "region"], ["town", "town"], ["area", "area"],
  ["landmark", "landmark"], ["addressLine", "address_line"], ["digitalAddress", "digital_address"], ["latitude", "latitude"], ["longitude", "longitude"],
  ["pickupEnabled", "pickup_enabled"], ["deliveryEnabled", "delivery_enabled"], ["pickupInstructions", "pickup_instructions"], ["avgPrepMinutes", "avg_prep_minutes"],
];

/** 409 the app answers by showing the refund policy with its checkbox. */
export const refundPolicyRequired = () => appError(ErrorCodes.REFUND_POLICY_NOT_ACCEPTED,
  "Read and accept the ChooLink vendor refund policy first.", 409, "refund_policy_not_accepted");

let bankCache: { at: number; data: unknown } | null = null;

export const VendorService = {
  /**
   * The phone to text about a new paid order, or null when SMS is off: platform switch (notifications.vendor_new_order_sms),
   * administrator block for this store, or the store's own choice. In-app and push alerts never depend on this.
   */
  async newOrderSmsPhone(m: EntityManager, vendorId: string): Promise<string | null> {
    if (!(await PlatformSettingService.value("notifications.vendor_new_order_sms", m))) return null;
    const v = rowsOf<{ phone: string | null; new_order_sms: boolean; new_order_sms_blocked_at: Date | null }>(await m.query(
      `SELECT phone, new_order_sms, new_order_sms_blocked_at FROM vendors WHERE id = $1`, [vendorId]))[0];
    return v && v.new_order_sms && !v.new_order_sms_blocked_at && v.phone ? v.phone : null;
  },

  /** Owner: SMS for every new order on or off. Returns what will actually happen (ChooLink may have it switched off). */
  async setOrderSms(actor: VendorActor, enabled: boolean, meta: RequestMeta) {
    const db = await getDataSource();
    const v = rowsOf<{ new_order_sms: boolean; new_order_sms_blocked_at: Date | null; new_order_sms_blocked_reason: string | null }>(await db.query(
      `UPDATE vendors SET new_order_sms = $2 WHERE id = $1 RETURNING new_order_sms, new_order_sms_blocked_at, new_order_sms_blocked_reason`, [actor.vendor.vendorId, enabled]))[0];
    await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_UPDATED, entityType: "vendors",
      entityId: actor.vendor.vendorId, summary: `New-order SMS ${enabled ? "on" : "off"}`, newValues: { newOrderSms: enabled }, meta });
    return this.orderSmsStatus(actor.vendor.vendorId, v);
  },

  async orderSmsStatus(vendorId: string, row?: { new_order_sms: boolean; new_order_sms_blocked_at: Date | null; new_order_sms_blocked_reason: string | null }) {
    const db = await getDataSource();
    const v = row ?? rowsOf<{ new_order_sms: boolean; new_order_sms_blocked_at: Date | null; new_order_sms_blocked_reason: string | null }>(await db.query(
      `SELECT new_order_sms, new_order_sms_blocked_at, new_order_sms_blocked_reason FROM vendors WHERE id = $1`, [vendorId]))[0];
    const platformOn = await PlatformSettingService.value("notifications.vendor_new_order_sms");
    return {
      enabled: v.new_order_sms, blockedByChooLink: !!v.new_order_sms_blocked_at, blockedReason: v.new_order_sms_blocked_reason,
      platformOff: !platformOn, smsWillBeSent: platformOn && v.new_order_sms && !v.new_order_sms_blocked_at,
      alwaysOn: ["in-app", "push"],
    };
  },

  /** Administrator: stop (or allow again) new-order SMS for one store, whatever the store chose. The owner is told. */
  async adminSetOrderSmsBlock(actorUserId: string, vendorId: string, blocked: boolean, reason: string | null, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const v = rowsOf<{ name: string }>(await m.query(
        `UPDATE vendors SET new_order_sms_blocked_at = CASE WHEN $2 THEN COALESCE(new_order_sms_blocked_at, now()) END,
                new_order_sms_blocked_by_user_id = CASE WHEN $2 THEN $3::uuid END, new_order_sms_blocked_reason = CASE WHEN $2 THEN $4::varchar END
          WHERE id = $1 RETURNING name`, [vendorId, blocked, actorUserId, reason]))[0];
      if (!v) throw Errors.notFound("Vendor");
      await writeAuditLog({ actorUserId, vendorId, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_UPDATED, entityType: "vendors", entityId: vendorId,
        summary: blocked ? `New-order SMS stopped by ChooLink${reason ? `: ${reason}` : ""}` : "New-order SMS allowed again by ChooLink", newValues: { blocked, reason }, meta }, m);
      const owners = (await m.query(`SELECT user_id FROM vendor_members WHERE vendor_id = $1 AND role = 'OWNER'`, [vendorId])) as { user_id: string }[];
      await notify(m, { type: NotificationType.VENDOR_SETTINGS_UPDATE, userIds: owners.map((o) => o.user_id),
        title: blocked ? "New-order SMS switched off" : "New-order SMS available again",
        body: blocked ? "ChooLink switched off SMS for new orders at your store. You still get every new order in the app and as a push notification, so keep notifications allowed on your phone."
          : "ChooLink allowed SMS for new orders at your store again. You can turn it on or off in your notification settings.",
        url: "/vendor/settings/notifications", dedupeKey: `order-sms-block:${vendorId}:${Date.now()}` });
    });
    dispatchAfterCommit();
    return this.orderSmsStatus(vendorId);
  },

  /**
   * A signed-in customer applies to sell. The vendor starts PENDING_REVIEW with the applicant as OWNER; they can already build the
   * storefront and menu, but nothing is visible or orderable until an administrator verifies the vendor and the payout account is active.
   */
  async apply(actor: Actor, input: VendorProfileInput & { ownerFullName: string; ghanaCardNumber: string; businessRegistrationNumber?: string | null; payout?: PayoutInput; refundPolicyVersion: number }, meta: RequestMeta) {
    requireCrypto();
    const db = await getDataSource();
    const result = await db.transaction(async (m) => {
      // A vendor owner's profile picture is the store logo: any personal photo is erased to save storage.
      const avatar = rowsOf<{ avatar_key: string | null }>(await m.query(`SELECT avatar_key FROM users WHERE id = $1`, [actor.userId]))[0]?.avatar_key;
      if (avatar) {
        await m.query(`UPDATE users SET avatar_key = NULL WHERE id = $1`, [actor.userId]);
        await queueStorageDelete(m, [avatar], "VENDOR_USES_LOGO");
      }
      const owned = rowsOf<{ id: string; status: string }>(await m.query(
        `SELECT v.id, v.status FROM vendor_members vm JOIN vendors v ON v.id = vm.vendor_id WHERE vm.user_id = $1 AND vm.role = 'OWNER' AND v.status IN ('PENDING_REVIEW','CHANGES_REQUESTED')`, [actor.userId]));
      if (owned.length) throw appError(ErrorCodes.VENDOR_APPLICATION_EXISTS, "You already have an application waiting for review.", 409, "vendor_application_exists");
      let slug = slugify(input.name!);
      if (rowsOf(await m.query(`SELECT 1 FROM vendors WHERE slug = $1`, [slug])).length) slug = slugWithSuffix(slug);
      const card = input.ghanaCardNumber.toUpperCase();
      const v = rowsOf<{ id: string }>(await m.query(
        `INSERT INTO vendors (slug, name, description, phone, email, region, town, area, landmark, address_line, digital_address, latitude, longitude,
                              owner_full_name, ghana_card_enc, ghana_card_last4, business_registration_number, pickup_enabled, delivery_enabled, pickup_instructions,
                              avg_prep_minutes, created_by_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING id`,
        [slug, input.name, input.description ?? null, input.phone, input.email ?? null, input.region, input.town, input.area, input.landmark ?? null,
         input.addressLine ?? null, input.digitalAddress ?? null, input.latitude ?? null, input.longitude ?? null, input.ownerFullName, encryptField(card),
         card.replace(/\D/g, "").slice(-4), input.businessRegistrationNumber ?? null, input.pickupEnabled ?? true, input.deliveryEnabled ?? false,
         input.pickupInstructions ?? null, input.avgPrepMinutes ?? 20, actor.userId]))[0];
      await m.query(`INSERT INTO vendor_members (vendor_id, user_id, role, added_by_user_id) VALUES ($1,$2,'OWNER',$2)`, [v.id, actor.userId]);
      // No application without the refund policy: the version must be the one the applicant was shown (else 409, the app reloads it).
      await PolicyService.acceptVendorRefundPolicy(m, { vendorId: v.id, userId: actor.userId, version: input.refundPolicyVersion, meta });
      if (input.payout) await storePayout(m, v.id, input.payout);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: v.id, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_APPLIED, entityType: "vendors", entityId: v.id, summary: `Vendor application: ${input.name}`, meta }, m);
      await notify(m, {
        type: NotificationType.ADMIN_ALERT, userIds: await adminIdsWith(m, [Permission.VENDORS_MANAGE]), title: "New vendor application",
        body: `${input.name} (${input.town}) applied to sell on ChooLink.`, url: `/admin/vendors/${v.id}`, dedupeKey: `vendor-applied:${v.id}`,
      });
      return v.id;
    });
    dispatchAfterCommit();
    return this.getMine(result);
  },

  async getMine(vendorId: string) {
    const db = await getDataSource();
    const v = await loadVendor(db, vendorId);
    return { ...privateVendorDto(v, await loadHours(db, vendorId), await loadZones(db, vendorId)), refundPolicy: await PolicyService.vendorStatus(null, v) };
  },

  async updateProfile(actor: VendorActor, input: VendorProfileInput, meta: RequestMeta) {
    const sets: string[] = []; const args: unknown[] = [actor.vendor.vendorId];
    for (const [k, col] of PROFILE_COLUMNS) {
      if (input[k] === undefined) continue;
      args.push(input[k]); sets.push(`${col} = $${args.length}`);
    }
    if (!sets.length) return this.getMine(actor.vendor.vendorId);
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const before = await loadVendor(m, actor.vendor.vendorId, true);
      const after = { ...before, pickup_enabled: input.pickupEnabled ?? before.pickup_enabled, delivery_enabled: input.deliveryEnabled ?? before.delivery_enabled };
      if (!after.pickup_enabled && !after.delivery_enabled) throw Errors.validation([{ field: "pickupEnabled", message: "Offer pickup, delivery or both" }]);
      if (after.delivery_enabled && !before.delivery_enabled && !(await loadZones(m, before.id, true)).length) {
        throw Errors.validation([{ field: "deliveryEnabled", message: "Add at least one delivery zone with its fee before switching on delivery" }]);
      }
      await m.query(`UPDATE vendors SET ${sets.join(", ")} WHERE id = $1`, args);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: before.id, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_UPDATED, entityType: "vendors", entityId: before.id, newValues: { ...input }, meta }, m);
    });
    return this.getMine(actor.vendor.vendorId);
  },

  /**
   * After an administrator asked for changes, the owner sends the application back for review. The current refund policy must be
   * accepted: pass refundPolicyVersion here (with the box ticked) when the owner has not accepted the current version yet.
   */
  async resubmit(actor: VendorActor, meta: RequestMeta, refundPolicyVersion?: number) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const v = await loadVendor(m, actor.vendor.vendorId, true);
      if (v.status !== "CHANGES_REQUESTED") throw Errors.invalidState("Only an application with requested changes can be sent again");
      if (refundPolicyVersion !== undefined) await PolicyService.acceptVendorRefundPolicy(m, { vendorId: v.id, userId: actor.userId, version: refundPolicyVersion, meta });
      else if ((await PolicyService.vendorStatus(m, v)).needsAcceptance) throw refundPolicyRequired();
      await m.query(`UPDATE vendors SET status = 'PENDING_REVIEW' WHERE id = $1`, [v.id]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: v.id, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_RESUBMITTED, entityType: "vendors", entityId: v.id, meta }, m);
      await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await adminIdsWith(m, [Permission.VENDORS_MANAGE]), title: "Vendor application updated",
        body: `${v.name} sent its application back for review.`, url: `/admin/vendors/${v.id}`, dedupeKey: `vendor-resubmit:${v.id}:${Date.now()}` });
    });
    dispatchAfterCommit();
    return this.getMine(actor.vendor.vendorId);
  },

  /** Open / close the store and pause new orders. Takes effect immediately in the marketplace. */
  async setAvailability(actor: VendorActor, input: { manualStatus?: "AUTO" | "OPEN" | "CLOSED"; acceptingOrders?: boolean }, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      await m.query(`UPDATE vendors SET manual_status = COALESCE($2, manual_status), accepting_orders = COALESCE($3, accepting_orders) WHERE id = $1`,
        [actor.vendor.vendorId, input.manualStatus ?? null, input.acceptingOrders ?? null]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_AVAILABILITY_CHANGED, entityType: "vendors", entityId: actor.vendor.vendorId, newValues: { ...input }, meta }, m);
    });
    return this.getMine(actor.vendor.vendorId);
  },

  /** Replaces the weekly timetable. Ranges on one day must not overlap. */
  async setHours(actor: VendorActor, ranges: { dayOfWeek: number; opensAt: string; closesAt: string }[]) {
    const byDay = new Map<number, { o: string; c: string }[]>();
    for (const r of ranges) {
      if (r.closesAt <= r.opensAt) throw Errors.validation([{ field: "hours", message: `On day ${r.dayOfWeek} the closing time must be after the opening time` }]);
      const list = byDay.get(r.dayOfWeek) ?? [];
      if (list.some((x) => r.opensAt < x.c && x.o < r.closesAt)) throw Errors.validation([{ field: "hours", message: `Opening hours on day ${r.dayOfWeek} overlap` }]);
      list.push({ o: r.opensAt, c: r.closesAt }); byDay.set(r.dayOfWeek, list);
    }
    const db = await getDataSource();
    await db.transaction(async (m) => {
      await m.query(`DELETE FROM vendor_hours WHERE vendor_id = $1`, [actor.vendor.vendorId]);
      for (const r of ranges) await m.query(`INSERT INTO vendor_hours (vendor_id, day_of_week, opens_at, closes_at) VALUES ($1,$2,$3,$4)`, [actor.vendor.vendorId, r.dayOfWeek, r.opensAt, r.closesAt]);
    });
    return this.getMine(actor.vendor.vendorId);
  },

  async saveZone(actor: VendorActor, input: { name: string; description?: string | null; feePesewas: number; minOrderPesewas?: number; isActive?: boolean; sortOrder?: number }, id?: string) {
    const db = await getDataSource();
    const row = await db.transaction(async (m) => {
      if (id) {
        const r = rowsOf<ZoneRow>(await m.query(
          `UPDATE delivery_zones SET name=$3, description=$4, fee_pesewas=$5, min_order_pesewas=COALESCE($6, min_order_pesewas), is_active=COALESCE($7, is_active), sort_order=COALESCE($8, sort_order)
            WHERE id=$1 AND vendor_id=$2 RETURNING *`,
          [id, actor.vendor.vendorId, input.name, input.description ?? null, input.feePesewas, input.minOrderPesewas ?? null, input.isActive ?? null, input.sortOrder ?? null]))[0];
        if (!r) throw Errors.notFound("Delivery zone");
        await ensureDeliveryStillPossible(m, actor.vendor.vendorId);
        return r;
      }
      return rowsOf<ZoneRow>(await m.query(
        `INSERT INTO delivery_zones (vendor_id, name, description, fee_pesewas, min_order_pesewas, is_active, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [actor.vendor.vendorId, input.name, input.description ?? null, input.feePesewas, input.minOrderPesewas ?? 0, input.isActive ?? true, input.sortOrder ?? 0]))[0];
    });
    return zoneDto(row);
  },

  /** Zones are deactivated, not deleted: past orders keep pointing at them. */
  async removeZone(actor: VendorActor, id: string) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const r = rowsOf<{ id: string }>(await m.query(`UPDATE delivery_zones SET is_active = false WHERE id = $1 AND vendor_id = $2 RETURNING id`, [id, actor.vendor.vendorId]));
      if (!r.length) throw Errors.notFound("Delivery zone");
      await ensureDeliveryStillPossible(m, actor.vendor.vendorId);
    });
  },

  /** A vendor has two images: the logo (also the owner's profile picture) and the storefront cover. */
  async setImage(actor: VendorActor, kind: "logo" | "cover", file: { buffer: Buffer; originalName: string }, meta: RequestMeta) {
    const db = await getDataSource();
    const col = kind === "logo" ? "logo_key" : "cover_key";
    const v = await loadVendor(db, actor.vendor.vendorId);
    await saveImage({ file, folder: `vendors/${v.id}/${kind}`, compress: kind === "logo" ? LOGO_COMPRESSION : COVER_COMPRESSION, previousKey: kind === "logo" ? v.logo_key : v.cover_key,
      persist: (key) => db.query(`UPDATE vendors SET ${col} = $2 WHERE id = $1`, [v.id, key]) });
    await writeAuditLog({ actorUserId: actor.userId, vendorId: v.id, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_IMAGE_CHANGED, entityType: "vendors", entityId: v.id, summary: `${kind === "logo" ? "Logo" : "Cover photo"} changed`, meta });
    return this.getMine(v.id);
  },

  async removeImage(actor: VendorActor, kind: "logo" | "cover") {
    const db = await getDataSource();
    const v = await loadVendor(db, actor.vendor.vendorId);
    await db.query(`UPDATE vendors SET ${kind === "logo" ? "logo_key" : "cover_key"} = NULL WHERE id = $1`, [v.id]);
    deleteStoredFile(kind === "logo" ? v.logo_key : v.cover_key);
  },


  /** Banks and Mobile Money providers Paystack can pay out to in Ghana (cached for 6 hours). */
  async payoutBanks() {
    if (!paymentsConfigured()) throw appError(ErrorCodes.PAYMENTS_UNAVAILABLE, "Payments are not configured yet", 503, "payments_unavailable");
    if (bankCache && Date.now() - bankCache.at < 6 * 3600_000) return bankCache.data;
    const client = paystack();
    const [momo, banks] = await Promise.all([listBanks(client, { currency: "GHS", type: "mobile_money" }), listBanks(client, { currency: "GHS", type: "ghipss" })]);
    const shape = (b: { name: string; code: string; active: boolean }) => ({ name: b.name, code: b.code });
    const data = { mobileMoney: momo.filter((b) => b.active).map(shape), banks: banks.filter((b) => b.active).map(shape) };
    bankCache = { at: Date.now(), data };
    return data;
  },

  /** Saves new payout details. For a verified vendor the Paystack subaccount is created or updated straight away. */
  async setPayout(actor: VendorActor, input: PayoutInput, meta: RequestMeta) {
    requireCrypto();
    const db = await getDataSource();
    await db.transaction(async (m) => {
      await storePayout(m, actor.vendor.vendorId, input);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_PAYOUT_CHANGED, entityType: "vendors", entityId: actor.vendor.vendorId,
        newValues: { method: input.method, bankCode: input.bankCode, accountLast4: input.accountNumber.slice(-4) }, meta }, m);
    });
    if (actor.vendor.status === "VERIFIED") await PayoutService.activate(actor.vendor.vendorId, actor.userId, meta);
    return this.getMine(actor.vendor.vendorId);
  },

  async listStaff(actor: VendorActor) {
    const db = await getDataSource();
    const rows = (await db.query(
      `SELECT vm.id, vm.role, vm.created_at, u.id AS user_id, u.first_name, u.last_name, u.phone FROM vendor_members vm JOIN users u ON u.id = vm.user_id
        WHERE vm.vendor_id = $1 ORDER BY vm.role, vm.created_at`, [actor.vendor.vendorId])) as { id: string; role: string; created_at: Date; user_id: string; first_name: string; last_name: string; phone: string | null }[];
    return rows.map((r) => ({ id: r.id, userId: r.user_id, name: `${r.first_name} ${r.last_name}`, phone: r.phone, role: r.role, addedAt: r.created_at }));
  },

  /** Adds an existing ChooLink account (found by phone number) as STAFF: they can handle orders and availability. */
  async addStaff(actor: VendorActor, phone: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const u = rowsOf<{ id: string; first_name: string }>(await m.query(`SELECT id, first_name FROM users WHERE phone = $1 AND status = 'ACTIVE' AND deleted_at IS NULL`, [phone]))[0];
      if (!u) throw Errors.notFound("ChooLink account with this phone number");
      const n = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM vendor_members WHERE vendor_id = $1`, [actor.vendor.vendorId]))[0].n;
      if (n >= 20) throw Errors.invalidState("A vendor can have at most 20 people");
      const r = rowsOf<{ id: string }>(await m.query(`INSERT INTO vendor_members (vendor_id, user_id, role, added_by_user_id) VALUES ($1,$2,'STAFF',$3) ON CONFLICT (vendor_id, user_id) DO NOTHING RETURNING id`, [actor.vendor.vendorId, u.id, actor.userId]));
      if (!r.length) throw Errors.exists("Staff member", "This person is already part of the vendor");
      await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_STAFF_ADDED, entityType: "users", entityId: u.id, meta }, m);
      await notify(m, { type: NotificationType.VENDOR_APPLICATION_UPDATE, userIds: [u.id], vendorId: actor.vendor.vendorId, title: `You were added to ${actor.vendor.name}`,
        body: `${actor.firstName} added you as staff. You can now see and handle its orders.`, url: "/vendor", dedupeKey: `staff-added:${r[0].id}` });
    });
    dispatchAfterCommit();
    return this.listStaff(actor);
  },

  async removeStaff(actor: VendorActor, memberId: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const r = rowsOf<{ user_id: string }>(await m.query(`DELETE FROM vendor_members WHERE id = $1 AND vendor_id = $2 AND role = 'STAFF' RETURNING user_id`, [memberId, actor.vendor.vendorId]));
      if (!r.length) throw Errors.notFound("Staff member");
      await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_STAFF_REMOVED, entityType: "users", entityId: r[0].user_id, meta }, m);
    });
  },
};

async function storePayout(m: EntityManager, vendorId: string, p: PayoutInput) {
  await m.query(
    `UPDATE vendors SET payout_method = $2, payout_bank_code = $3, payout_bank_name = $4, payout_account_enc = $5, payout_account_last4 = $6, payout_account_name = $7,
            payout_status = CASE WHEN paystack_subaccount_code IS NULL THEN 'PENDING' ELSE payout_status END, payout_error = NULL WHERE id = $1`,
    [vendorId, p.method, p.bankCode, p.bankName, encryptField(p.accountNumber), p.accountNumber.slice(-4), p.accountName]);
}

/** Switching off the last delivery zone also switches off delivery, so customers are never offered a delivery with no price. */
async function ensureDeliveryStillPossible(m: EntityManager, vendorId: string) {
  const active = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM delivery_zones WHERE vendor_id = $1 AND is_active`, [vendorId]))[0].n;
  if (active === 0) await m.query(`UPDATE vendors SET delivery_enabled = false, pickup_enabled = true WHERE id = $1 AND delivery_enabled`, [vendorId]);
}

/**
 * Paystack subaccount = where the vendor's share of every payment is settled (bank account or Mobile Money wallet). ChooLink keeps
 * only its commission through `transaction_charge`, so the subaccount's own percentage_charge is 0.
 */
export const PayoutService = {
  async activate(vendorId: string, actorUserId: string | null, meta?: RequestMeta): Promise<{ status: string; error: string | null }> {
    const db = await getDataSource();
    const v = await loadVendor(db, vendorId);
    if (!v.payout_account_enc || !v.payout_bank_code) return { status: v.payout_status, error: "Payout details are missing" };
    if (!paymentsConfigured()) {
      await db.query(`UPDATE vendors SET payout_status = 'PENDING', payout_error = 'Payments are not configured on the server yet' WHERE id = $1`, [vendorId]);
      return { status: "PENDING", error: "Payments are not configured on the server yet" };
    }
    const accountNumber = decryptField(v.payout_account_enc);
    try {
      const body = {
        business_name: v.name.slice(0, 100), settlement_bank: v.payout_bank_code, account_number: accountNumber, percentage_charge: 0,
        description: `ChooLink vendor ${v.slug}`, primary_contact_name: v.owner_full_name, primary_contact_phone: v.phone, primary_contact_email: v.email ?? undefined,
        metadata: { vendorId: v.id, app: env.appName },
      };
      // Test-mode and live-mode subaccounts are separate on Paystack: a code saved under test keys is unknown after switching
      // to live keys (and vice versa). When Paystack does not recognise the saved code, create a fresh subaccount instead.
      let sub;
      if (v.paystack_subaccount_code) {
        try {
          sub = await updateSubaccount(paystack(), v.paystack_subaccount_code, body);
        } catch (err) {
          if (!(err instanceof PaystackApiError) || (err.statusCode !== 404 && !/not found|invalid subaccount/i.test(err.message))) throw err;
          sub = await createSubaccount(paystack(), body);
        }
      } else {
        sub = await createSubaccount(paystack(), body);
      }
      await db.transaction(async (m) => {
        await m.query(`UPDATE vendors SET paystack_subaccount_code = $2, payout_status = 'ACTIVE', payout_error = NULL, payout_account_name = COALESCE($3, payout_account_name) WHERE id = $1`,
          [vendorId, sub.subaccount_code, typeof sub.account_name === "string" && sub.account_name ? sub.account_name : null]);
        await writeAuditLog({ actorUserId, vendorId, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_PAYOUT_ACTIVATED, entityType: "vendors", entityId: vendorId, newValues: { subaccount: sub.subaccount_code }, meta }, m);
        await notify(m, { type: NotificationType.VENDOR_PAYOUT_UPDATE, userIds: (await m.query(`SELECT user_id FROM vendor_members WHERE vendor_id = $1 AND role = 'OWNER'`, [vendorId]) as { user_id: string }[]).map((r) => r.user_id),
          vendorId, title: "Payouts are set up", body: "Your share of every order will now be paid to your account automatically by Paystack.", url: "/vendor/settings/payout", dedupeKey: `payout-active:${vendorId}:${sub.subaccount_code}` });
      });
      dispatchAfterCommit();
      return { status: "ACTIVE", error: null };
    } catch (err) {
      const message = err instanceof PaystackApiError ? err.message : "Could not reach Paystack";
      await db.query(`UPDATE vendors SET payout_status = 'FAILED', payout_error = $2 WHERE id = $1`, [vendorId, message.slice(0, 300)]);
      if (!(err instanceof PaystackApiError) || err.statusCode === null || (err.statusCode ?? 0) >= 500) console.error("Paystack subaccount setup failed", message);
      return { status: "FAILED", error: message };
    }
  },
};

/** Commission rate that applies to a vendor right now (its own rate, or the platform's). */
export const commissionRateFor = (v: { commission_rate_bps_override: number | null }, platformRate: number): number => v.commission_rate_bps_override ?? platformRate;
