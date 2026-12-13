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
  `);
}

export async function down(): Promise<void> {
  throw new Error("Deletion retention is forward-only: detached newsletter records must never be discarded to restore NOT NULL.");
}
