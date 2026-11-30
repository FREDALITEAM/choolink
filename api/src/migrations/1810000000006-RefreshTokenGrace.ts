import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Refresh-token rotation that tolerates parallel refreshes. When an access token expires, a web app usually sends several
 * requests at once (on Vercel each can run on a different server), and each tries to refresh with the same refresh token. The
 * first rotates it; before this change the second looked like a stolen, replayed token and the whole session was killed, so
 * people were signed out every 15 minutes.
 *  - previous_refresh_token_hash / rotated_at: the token that was just replaced, accepted for a short grace window.
 *  - refresh_secret_enc: the CURRENT refresh secret, encrypted with DATA_ENCRYPTION_KEY, so a parallel refresh inside the grace
 *    window receives the SAME new refresh token instead of a different one (the browser ends up with one consistent token).
 * A replay of the old token after the grace window, or of any older token, still revokes the session.
 */
export class RefreshTokenGrace1810000000006 implements MigrationInterface {
  name = "RefreshTokenGrace1810000000006";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE user_sessions ADD COLUMN previous_refresh_token_hash char(64), ADD COLUMN rotated_at timestamptz, ADD COLUMN refresh_secret_enc text`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE user_sessions DROP COLUMN refresh_secret_enc, DROP COLUMN rotated_at, DROP COLUMN previous_refresh_token_hash`);
  }
}
