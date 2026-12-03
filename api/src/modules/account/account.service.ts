import { getDataSource } from "@/database/data-source";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { rowsOf } from "@/lib/money/money";
import { saveImage, deleteStoredFile } from "@/lib/storage/imageUpload";
import { AVATAR_COMPRESSION } from "@/lib/storage/createWithImages";
import { dispatchAfterCommit } from "@/lib/notifications/notify";
import { OtpService, invalidCode } from "@/modules/auth/otp.service";
import { buildProfile, maskPhone } from "@/modules/auth/auth.service";
import { revokeAllSessions } from "@/modules/auth/session.service";
import { verifyPassword } from "@/lib/security/crypto";
import { queueSms } from "@/lib/notifications/smsOutbox";
import { EmailService } from "@/lib/email/email.service";

export interface AddressInput {
  label: string; town?: string | null; area: string; landmark?: string | null; directions?: string | null; mapUrl?: string | null;
  latitude?: number | null; longitude?: number | null; recipientPhone?: string | null; isDefault?: boolean;
}
interface AddressRow {
  id: string; label: string; town: string | null; area: string; landmark: string | null; directions: string | null; map_url: string | null;
  latitude: string | null; longitude: string | null; recipient_phone: string | null; is_default: boolean; created_at: Date;
}
export const addressDto = (a: AddressRow) => ({
  id: a.id, label: a.label, town: a.town, area: a.area, landmark: a.landmark, directions: a.directions, mapUrl: a.map_url,
  latitude: a.latitude === null ? null : Number(a.latitude), longitude: a.longitude === null ? null : Number(a.longitude),
  recipientPhone: a.recipient_phone, isDefault: a.is_default, createdAt: a.created_at,
});
const MAX_ADDRESSES = 10;

export const AccountService = {
  async updateProfile(actor: Actor, input: { firstName?: string; lastName?: string; email?: string | null; communityDisplayName?: string | null }, meta: RequestMeta) {
    const db = await getDataSource();
    if (input.email) {
      const taken = rowsOf<{ id: string }>(await db.query(`SELECT id FROM users WHERE email = $1 AND deleted_at IS NULL AND id <> $2`, [input.email, actor.userId]));
      if (taken.length) throw appError(ErrorCodes.EMAIL_TAKEN, "This email address is already used by another account.", 409, "email_taken");
    }
    await db.transaction(async (m) => {
      await m.query(
        `UPDATE users SET first_name = COALESCE($2, first_name), last_name = COALESCE($3, last_name),
                email = CASE WHEN $4::boolean THEN $5 ELSE email END,
                community_display_name = CASE WHEN $6::boolean THEN $7 ELSE community_display_name END
          WHERE id = $1`,
        [actor.userId, input.firstName ?? null, input.lastName ?? null, input.email !== undefined, input.email ?? null,
         input.communityDisplayName !== undefined, input.communityDisplayName ?? null]);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.ACCOUNT, action: AuditAction.USER_UPDATED, entityType: "users", entityId: actor.userId, newValues: { ...input }, meta }, m);
    });
    return buildProfile(actor);
  },

  async setAvatar(actor: Actor, file: { buffer: Buffer; originalName: string }) {
    if (actor.memberships.some((x) => x.role === "OWNER")) {
      throw appError(ErrorCodes.VENDOR_USES_LOGO, "Your store logo is your profile picture. Change it in your storefront settings.", 409, "vendor_uses_logo");
    }
    const db = await getDataSource();
    const prev = rowsOf<{ avatar_key: string | null }>(await db.query(`SELECT avatar_key FROM users WHERE id = $1`, [actor.userId]))[0]?.avatar_key ?? null;
    await saveImage({ file, folder: `users/${actor.userId}`, compress: AVATAR_COMPRESSION, previousKey: prev,
      persist: (key) => db.query(`UPDATE users SET avatar_key = $2 WHERE id = $1`, [actor.userId, key]) });
    return buildProfile(actor);
  },

  async removeAvatar(actor: Actor) {
    const db = await getDataSource();
    const prev = rowsOf<{ avatar_key: string | null }>(await db.query(`SELECT avatar_key FROM users WHERE id = $1`, [actor.userId]))[0]?.avatar_key ?? null;
    await db.query(`UPDATE users SET avatar_key = NULL WHERE id = $1`, [actor.userId]);
    deleteStoredFile(prev);
  },

  /**
   * Step 1 of changing the phone number: the CURRENT password is required (a stolen session alone cannot move the account), then a code
   * is sent to the NEW number.
   */
  async requestPhoneChange(actor: Actor, newPhone: string, currentPassword: string) {
    const db = await getDataSource();
    const u = rowsOf<{ password_hash: string | null; phone: string | null }>(await db.query(`SELECT password_hash, phone FROM users WHERE id = $1`, [actor.userId]))[0];
    if (!u?.password_hash || !(await verifyPassword(currentPassword, u.password_hash))) {
      throw Errors.validation([{ field: "currentPassword", message: "Your current password is incorrect" }]);
    }
    if (u.phone === newPhone) throw Errors.validation([{ field: "phone", message: "This is already your phone number" }]);
    const taken = rowsOf<{ id: string }>(await db.query(`SELECT id FROM users WHERE phone = $1 AND deleted_at IS NULL`, [newPhone]));
    if (taken.length) throw appError(ErrorCodes.PHONE_TAKEN, "This phone number already belongs to an account.", 409, "phone_taken");
    const timing = await db.transaction((m) => OtpService.issue(m, actor.userId, "PHONE_CHANGE", newPhone));
    dispatchAfterCommit();
    return timing;
  },

  /**
   * Step 2: the code proves the person holds the new number. Then the OLD number gets an SMS (so the owner learns of it even if this
   * was not them), every other session is signed out, and a verified e-mail gets a notice.
   */
  async confirmPhoneChange(actor: Actor, code: string, meta: RequestMeta) {
    const res = await OtpService.check(actor.userId, "PHONE_CHANGE", code);
    if (!res.ok) throw invalidCode(res.message);
    const db = await getDataSource();
    const before = await db.transaction(async (m) => {
      const taken = rowsOf<{ id: string }>(await m.query(`SELECT id FROM users WHERE phone = $1 AND deleted_at IS NULL AND id <> $2`, [res.phone, actor.userId]));
      if (taken.length) throw appError(ErrorCodes.PHONE_TAKEN, "This phone number already belongs to an account.", 409, "phone_taken");
      const old = rowsOf<{ phone: string | null; email: string | null; email_verified_at: Date | null; first_name: string }>(await m.query(
        `SELECT phone, email, email_verified_at, first_name FROM users WHERE id = $1 FOR UPDATE`, [actor.userId]))[0];
      await m.query(`UPDATE users SET phone = $2, phone_verified_at = now() WHERE id = $1`, [actor.userId, res.phone]);
      await revokeAllSessions(m, actor.userId, "PHONE_CHANGED", actor.sessionId);
      if (old?.phone && old.phone !== res.phone) {
        await queueSms(m, { to: old.phone, kind: "TRANSACTIONAL", eventType: "PHONE_CHANGED", userId: actor.userId,
          body: `ChooLink: the phone number on your account was changed to ${maskPhone(res.phone)}. If this was not you, contact ChooLink support now.` });
      }
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.SECURITY, action: AuditAction.PHONE_CHANGED, entityType: "users", entityId: actor.userId,
        oldValues: { phone: old?.phone ? maskPhone(old.phone) : null }, newValues: { phone: maskPhone(res.phone) }, meta }, m);
      return old;
    });
    dispatchAfterCommit();
    if (before?.email && before.email_verified_at) {
      void EmailService.sendNotice(before.email, { subject: "ChooLink: your phone number was changed", title: "Your phone number was changed",
        intro: `Hi ${before.first_name}, the phone number on your ChooLink account was changed to ${maskPhone(res.phone)} and your other devices were signed out. If this was not you, contact ChooLink support immediately.` });
    }
    return buildProfile({ ...actor, phone: res.phone });
  },

  async listAddresses(actor: Actor) {
    const db = await getDataSource();
    const rows = rowsOf<AddressRow>(await db.query(`SELECT * FROM customer_addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC`, [actor.userId]));
    return rows.map(addressDto);
  },

  async saveAddress(actor: Actor, input: AddressInput, id?: string) {
    const db = await getDataSource();
    return db.transaction(async (m) => {
      // One address save per user at a time, so two taps at the same moment cannot both insert.
      await m.query(`SELECT pg_advisory_xact_lock(hashtext('addresses:' || $1))`, [actor.userId]);
      const makeDefault = input.isDefault === true;
      if (makeDefault) await m.query(`UPDATE customer_addresses SET is_default = false WHERE user_id = $1 AND is_default`, [actor.userId]);
      const vals = [input.label, input.town ?? null, input.area, input.landmark ?? null, input.directions ?? null, input.mapUrl ?? null,
        input.latitude ?? null, input.longitude ?? null, input.recipientPhone ?? null];
      let row: AddressRow | undefined;
      if (id) {
        row = rowsOf<AddressRow>(await m.query(
          `UPDATE customer_addresses SET label=$3, town=$4, area=$5, landmark=$6, directions=$7, map_url=$8, latitude=$9, longitude=$10, recipient_phone=$11,
                  is_default = CASE WHEN $12::boolean THEN true ELSE is_default END
            WHERE id = $1 AND user_id = $2 RETURNING *`, [id, actor.userId, ...vals, makeDefault]))[0];
        if (!row) throw Errors.notFound("Address");
      } else {
        // Same address saved again (a checkout retry after a network error, a double tap): return the one already saved.
        const same = rowsOf<AddressRow>(await m.query(
          `SELECT * FROM customer_addresses WHERE user_id = $1 AND label = $2 AND town IS NOT DISTINCT FROM $3 AND area = $4 AND landmark IS NOT DISTINCT FROM $5
              AND directions IS NOT DISTINCT FROM $6 AND map_url IS NOT DISTINCT FROM $7 AND latitude IS NOT DISTINCT FROM $8::numeric AND longitude IS NOT DISTINCT FROM $9::numeric
              AND recipient_phone IS NOT DISTINCT FROM $10 ORDER BY created_at DESC LIMIT 1`, [actor.userId, ...vals]))[0];
        if (same) {
          if (makeDefault && !same.is_default) await m.query(`UPDATE customer_addresses SET is_default = true WHERE id = $1`, [same.id]);
          return addressDto(makeDefault ? { ...same, is_default: true } : same);
        }
        const n = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM customer_addresses WHERE user_id = $1`, [actor.userId]))[0].n;
        if (n >= MAX_ADDRESSES) throw Errors.invalidState(`You can save up to ${MAX_ADDRESSES} addresses. Remove one first.`);
        const first = n === 0;
        row = rowsOf<AddressRow>(await m.query(
          `INSERT INTO customer_addresses (user_id, label, town, area, landmark, directions, map_url, latitude, longitude, recipient_phone, is_default)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [actor.userId, ...vals, makeDefault || first]))[0];
      }
      return addressDto(row);
    });
  },

  async deleteAddress(actor: Actor, id: string) {
    const db = await getDataSource();
    const res = rowsOf<{ id: string }>(await db.query(`DELETE FROM customer_addresses WHERE id = $1 AND user_id = $2 RETURNING id`, [id, actor.userId]));
    if (!res.length) throw Errors.notFound("Address");
  },
};
