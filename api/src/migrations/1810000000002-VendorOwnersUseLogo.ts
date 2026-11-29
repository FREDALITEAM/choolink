import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Vendor owners have no personal profile photo: their store logo is their profile picture (vendors keep a logo and a cover photo).
 * Owners' existing personal photos are queued for deletion from storage (the storage-cleanup job erases them) and cleared.
 * Customers' and staff members' profile photos are not touched.
 */
export class VendorOwnersUseLogo1810000000002 implements MigrationInterface {
  name = "VendorOwnersUseLogo1810000000002";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`INSERT INTO storage_delete_queue (storage_key, reason)
                   SELECT u.avatar_key, 'VENDOR_USES_LOGO' FROM users u
                    WHERE u.avatar_key IS NOT NULL AND EXISTS (SELECT 1 FROM vendor_members vm WHERE vm.user_id = u.id AND vm.role = 'OWNER')
                   ON CONFLICT (storage_key) DO NOTHING`);
    await q.query(`UPDATE users u SET avatar_key = NULL
                    WHERE u.avatar_key IS NOT NULL AND EXISTS (SELECT 1 FROM vendor_members vm WHERE vm.user_id = u.id AND vm.role = 'OWNER')`);
  }

  public async down(): Promise<void> {
    // Nothing to restore: the files were erased from storage.
  }
}
