import { sql, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`
DO $$ BEGIN
  IF current_user NOT IN ('arnaud_cms_owner','arnaud_cms_migrator') THEN
    RAISE EXCEPTION 'Use the existing Arnaud-only migration identity';
  END IF;
END $$;
CREATE TABLE arnaud_cms.media_deletion_intents (
  media_id uuid PRIMARY KEY,
  actor_id uuid NOT NULL,
  manifest jsonb NOT NULL,
  phase text NOT NULL CHECK (phase IN ('reserved','objects-removed','complete')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX media_deletion_upload_identity ON arnaud_cms.media_deletion_intents ((manifest->'media'->>'uploadIdentity'));
-- Existing site default privileges grant runtime DELETE on new tables; remove
-- that inherited default grant for the durable deletion journal explicitly.
REVOKE ALL ON arnaud_cms.media_deletion_intents FROM PUBLIC, anon, authenticated, service_role, arnaud_cms_runtime;
GRANT SELECT, INSERT, UPDATE ON arnaud_cms.media_deletion_intents TO arnaud_cms_runtime;

-- The runtime deliberately cannot read the operator journal. Only answer for
-- an existing native Media row, without disclosing import details or credentials.
CREATE FUNCTION arnaud_cms.media_has_import(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM arnaud_cms.media m JOIN arnaud_cms.media_imports i
      ON i.media_id=m.id OR i.id=m.id OR i.id::text=m.upload_identity
    WHERE m.id=target
  )
$$;
REVOKE ALL ON FUNCTION arnaud_cms.media_has_import(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION arnaud_cms.media_has_import(uuid) TO arnaud_cms_runtime;

-- Raw pasted URLs don't necessarily produce a Payload relationship. Canonical
-- filenames and IDs are ASCII; decode their escaped characters before matching.
CREATE FUNCTION arnaud_cms.media_link_text(value text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
DECLARE code text; result text := lower(value);
BEGIN
  IF strpos(result, '%') > 0 THEN
    result := regexp_replace(result, '%(25)+([0-9a-f]{2})', '%\\2', 'g');
    FOR code IN SELECT DISTINCT m[1] FROM regexp_matches(result, '%([2-7][0-9a-f])', 'g') m LOOP
      result := replace(result, '%' || code, lower(chr(get_byte(decode(code, 'hex'), 0))));
    END LOOP;
  END IF;
  RETURN result;
END $$;
CREATE FUNCTION arnaud_cms.guard_media_deletion_links() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE content text;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('arnaud_cms.media_links', 0));
  content := arnaud_cms.media_link_text(to_jsonb(NEW)::text);
  IF EXISTS (SELECT 1 FROM arnaud_cms.media_deletion_intents i
    WHERE strpos(content,i.media_id::text)>0
       OR strpos(content,lower(i.manifest->'media'->>'uploadIdentity'))>0
       OR (strpos(content,lower(i.manifest->'media'->>'filename'))>0
           AND (i.phase<>'complete' OR NOT EXISTS (
             SELECT 1 FROM arnaud_cms.media m WHERE m.filename=i.manifest->'media'->>'filename'
           )))) THEN
    RAISE EXCEPTION 'This upload is reserved for deletion or has been deleted';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION arnaud_cms.media_link_text(text), arnaud_cms.guard_media_deletion_links()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION arnaud_cms.media_link_text(text), arnaud_cms.guard_media_deletion_links()
  TO arnaud_cms_runtime;
DO $$ DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['posts','_posts_v','videos','_videos_v','fashion_projects',
    '_fashion_projects_v','site_settings','_site_settings_v','site_settings_social_links',
    '_site_settings_v_version_social_links'] LOOP
    EXECUTE format('CREATE TRIGGER arnaud_delete_guard_links BEFORE INSERT OR UPDATE ON arnaud_cms.%I FOR EACH ROW EXECUTE FUNCTION arnaud_cms.guard_media_deletion_links()', target);
  END LOOP;
END $$;

-- The per-original SHARE/UPDATE lock order serializes new saved relationships
-- against reservation. A durable intent blocks references even after a crash.
CREATE FUNCTION arnaud_cms.guard_media_deletion_reference() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, arnaud_cms AS $$
DECLARE target uuid;
BEGIN
  target := (to_jsonb(NEW)->>TG_ARGV[0])::uuid;
  IF target IS NULL THEN RETURN NEW; END IF;
  PERFORM 1 FROM arnaud_cms.media WHERE id=target FOR SHARE;
  IF EXISTS (SELECT 1 FROM arnaud_cms.media_deletion_intents WHERE media_id=target) THEN
    RAISE EXCEPTION 'This upload is reserved for deletion; choose another Media item';
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION arnaud_cms.guard_media_deletion_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, arnaud_cms AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM arnaud_cms.media_deletion_intents
    WHERE media_id=NEW.id OR manifest->'media'->>'uploadIdentity'=NEW.upload_identity) THEN
    RAISE EXCEPTION 'This upload is reserved for deletion or has been deleted';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION arnaud_cms.guard_media_deletion_reference(), arnaud_cms.guard_media_deletion_identity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION arnaud_cms.guard_media_deletion_reference(), arnaud_cms.guard_media_deletion_identity() TO arnaud_cms_runtime;
CREATE TRIGGER arnaud_media_deletion_identity BEFORE INSERT OR UPDATE ON arnaud_cms.media
FOR EACH ROW EXECUTE FUNCTION arnaud_cms.guard_media_deletion_identity();

-- Discover only actual single-column native FKs to this site's Media table.
-- The runtime proof refuses deletion if a later schema adds an unguarded FK.
DO $$ DECLARE item record;
BEGIN
  FOR item IN
    SELECT n.nspname, c.relname, a.attname
    FROM pg_constraint fk JOIN pg_class c ON c.oid=fk.conrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=fk.conkey[1]
    WHERE fk.contype='f' AND fk.confrelid='arnaud_cms.media'::regclass
      AND n.nspname='arnaud_cms' AND cardinality(fk.conkey)=1
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON %I.%I FOR EACH ROW EXECUTE FUNCTION arnaud_cms.guard_media_deletion_reference(%L)',
      'arnaud_delete_guard_' || item.attname, item.attname, item.nspname, item.relname, item.attname);
  END LOOP;
END $$;
  `);
}

export async function down(): Promise<void> {
  throw new Error("Media deletion is forward-only. Never remove reservation guards while intents or deleted identities may remain.");
}
