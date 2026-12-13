import { sql, type MigrateUpArgs } from "@payloadcms/db-postgres";

// Preserve publication keys, recipients and provider receipts when native
// Payload removes an unpublished post. The existing FK already uses SET NULL.
export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`
DO $$ BEGIN
  IF current_user NOT IN ('arnaud_cms_owner','arnaud_cms_migrator') THEN
    RAISE EXCEPTION 'Use the existing Arnaud-only migration identity';
  END IF;
END $$;
ALTER TABLE arnaud_cms.newsletter_deliveries ALTER COLUMN post_id DROP NOT NULL;
-- Payload catches some version-cleanup errors and can continue to delete
-- the parent. Never detach authored history when that happens.
ALTER TABLE arnaud_cms._posts_v
  DROP CONSTRAINT "_posts_v_parent_id_posts_id_fk",
  ADD CONSTRAINT "_posts_v_parent_id_posts_id_fk"
    FOREIGN KEY (parent_id) REFERENCES arnaud_cms.posts(id) ON DELETE CASCADE;
  `);
}

export async function down(): Promise<void> {
  throw new Error("Deletion retention is forward-only: detached newsletter records must never be discarded to restore NOT NULL.");
}
