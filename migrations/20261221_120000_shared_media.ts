import { sql, type MigrateUpArgs } from "./static";

export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`
DO $$ BEGIN
  IF current_user NOT IN ('arnaud_cms_owner','arnaud_cms_migrator') THEN
    RAISE EXCEPTION 'Use the existing Arnaud-only migration identity';
  END IF;
END $$;

ALTER TABLE arnaud_cms.videos ADD COLUMN shared_film_id uuid;
ALTER TABLE arnaud_cms._videos_v ADD COLUMN version_shared_film_id uuid;
ALTER TABLE arnaud_cms.fashion_projects ADD COLUMN shared_film_id uuid;
ALTER TABLE arnaud_cms._fashion_projects_v ADD COLUMN version_shared_film_id uuid;
ALTER TYPE arnaud_cms.enum_videos_video_source ADD VALUE 'shared';
ALTER TYPE arnaud_cms.enum__videos_v_version_video_source ADD VALUE 'shared';

CREATE TABLE arnaud_cms.shared_media_publications (
  collection text NOT NULL CHECK (collection IN ('posts', 'videos', 'fashion-projects')),
  document_id uuid NOT NULL,
  asset_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('video', 'image', 'gif', 'audio', 'document')),
  reference text PRIMARY KEY,
  desired boolean NOT NULL,
  confirmed boolean NOT NULL DEFAULT false,
  playback_url text,
  poster_url text,
  filename text
);
CREATE UNIQUE INDEX shared_media_active_placement ON arnaud_cms.shared_media_publications (collection, document_id, asset_id) WHERE desired;
CREATE INDEX shared_media_pending_placement ON arnaud_cms.shared_media_publications (collection, document_id) WHERE NOT confirmed;

REVOKE ALL ON arnaud_cms.shared_media_publications FROM PUBLIC, anon, authenticated, service_role, arnaud_cms_runtime;
GRANT SELECT, INSERT, UPDATE ON arnaud_cms.shared_media_publications TO arnaud_cms_runtime;
  `);
}

export async function down(): Promise<void> {
  throw new Error("Withdraw shared media grants before retiring this migration. Reference history is needed for reconciliation.");
}
