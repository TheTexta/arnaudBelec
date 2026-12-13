import { sql, type PostgresAdapter } from "@payloadcms/db-postgres";
import type { Payload } from "payload";
import { digest } from "./reset";
import { manifestDigest, type DeletionManifest, type DeletionRepository, type ManagedOriginal } from "./media-deletion-core";

type DB = PostgresAdapter["drizzle"];
type Raw = Record<string, unknown>;
// Complete native content/history scopes, not the bounded usage summary. Missing
// scopes (including disabled-but-retained categories) are incomplete evidence.
const linkTables = [
  "posts", "_posts_v", "videos", "_videos_v", "fashion_projects", "_fashion_projects_v",
  "site_settings", "_site_settings_v", "site_settings_social_links", "_site_settings_v_version_social_links",
] as const;
export const DELETION_CONTENT_TABLES = [
  ...linkTables, "posts_rels", "_posts_v_rels", "videos_rels", "_videos_v_rels",
  "fashion_projects_rels", "_fashion_projects_v_rels", "site_settings_rels", "_site_settings_v_rels",
] as const;
const table = (name: string) => sql`${sql.identifier("arnaud_cms")}.${sql.identifier(name)}`;

function original(row: Raw): ManagedOriginal {
  return {
    id: String(row.id), filename: String(row.filename ?? ""), prefix: String(row.prefix ?? ""),
    objectKey: String(row._objectkey ?? ""), uploadIdentity: String(row.upload_identity ?? ""),
    verified: row.verified === true, sha256: String(row.sha256 ?? ""), bytes: Number(row.filesize), mime: String(row.mime_type ?? ""),
    createdAt: String(row.created_at ?? ""), fingerprint: digest(row),
  };
}

export async function inspectMediaDeletion(db: DB, id: string, actor: string, lock = false) {
  const result = await db.execute(sql`select to_jsonb(m) as record from arnaud_cms.media m where id=${id}::uuid ${lock ? sql`for update` : sql``}`);
  if (!result.rows[0]) throw new Error("Media item not found.");
  const media = original(result.rows[0].record as Raw);
  const blockers: string[] = [];
  const intentTable = await db.execute(sql`select to_regclass('arnaud_cms.media_deletion_intents') is not null as installed`);
  if (intentTable.rows[0]?.installed !== true) return { media, blockers: ["Deletion reservation migration is not installed."] };
  if ((await db.execute(sql`select media_id from arnaud_cms.media_deletion_intents where media_id=${id}::uuid`)).rows.length) blockers.push("A deletion reservation already exists. Inspect the retained record and reconcile; do not retry blindly.");
  const installed = await db.execute(sql`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='arnaud_cms' and c.relkind='r'`);
  const names = new Set(installed.rows.map(row => String(row.relname)));
  if (!names.has("payload_locked_documents") || !names.has("payload_locked_documents_rels")) blockers.push("Native editor lock evidence is incomplete.");
  else {
    const locks = await db.execute(sql`select to_jsonb(d) as record,
      (select jsonb_agg(to_jsonb(r)) from arnaud_cms.payload_locked_documents_rels r where r.parent_id=d.id) as relationships
      from arnaud_cms.payload_locked_documents d where exists(select 1 from arnaud_cms.payload_locked_documents_rels r where r.parent_id=d.id and r.media_id=${id}::uuid)`);
    for (const row of locks.rows) {
      const record = row.record as Raw;
      const relationships = row.relationships as Raw[];
      const users = relationships.filter(r => r.path === "user" && r.cms_users_id === actor);
      const documents = relationships.filter(r => r.path === "document" && r.media_id === id);
      const unexpected = relationships.some(r => Object.entries(r).some(([key, value]) => key.endsWith("_id") && !["parent_id", "cms_users_id", "media_id"].includes(key) && value != null));
      // This editor's native lease is not a content use. Never override another
      // user's lease or accept mixed document/global lock relationships.
      if (record.global_slug || users.length !== 1 || documents.length !== 1 || relationships.length !== 2 || unexpected) blockers.push("Another editor or an unclear native document lock blocks removal.");
    }
  }
  const linkGuards = await db.execute(sql`select c.relname from pg_trigger t
    join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='arnaud_cms' and t.tgname='arnaud_delete_guard_links' and t.tgenabled in ('O','A')
      and t.tgfoid='arnaud_cms.guard_media_deletion_links()'::regprocedure`);
  if (linkTables.some(name => !linkGuards.rows.some(row => row.relname === name))) blockers.push("Saved link guards are incomplete.");
  for (const name of DELETION_CONTENT_TABLES) {
    if (!names.has(name)) { blockers.push(`Saved-use coverage is incomplete: ${name} is unavailable.`); continue; }
    // Include raw Lexical bodies, inactive selections, orphan/null-parent
    // versions and filename links, not just server-derived relationship indexes.
    const used = await db.execute(sql`select exists(select 1 from ${table(name)} t,
      lateral arnaud_cms.media_link_text(to_jsonb(t)::text) as content where
      strpos(content, lower(${id}))>0 or
      (${media.uploadIdentity}<>'' and strpos(content,lower(${media.uploadIdentity}))>0) or
      (${media.filename}<>'' and strpos(content,lower(${media.filename}))>0)) as used`);
    if (used.rows[0]?.used !== false) blockers.push(`A saved use or retained history exists in ${name}.`);
  }
  // Every actual Media FK must be guarded, even one added after this feature.
  // Unknown/new relationships are inspected too rather than silently omitted.
  const foreignKeys = await db.execute(sql`
    select n.nspname,c.relname,a.attname,cardinality(fk.conkey) as width,
      exists(select 1 from pg_trigger t join pg_proc f on f.oid=t.tgfoid join pg_namespace fn on fn.oid=f.pronamespace
        where t.tgrelid=fk.conrelid and t.tgname='arnaud_delete_guard_'||a.attname
          and t.tgenabled in ('O','A') and f.proname='guard_media_deletion_reference' and fn.nspname='arnaud_cms') as guarded
    from pg_constraint fk join pg_class c on c.oid=fk.conrelid join pg_namespace n on n.oid=c.relnamespace
      join pg_attribute a on a.attrelid=c.oid and a.attnum=fk.conkey[1]
    where fk.contype='f' and fk.confrelid='arnaud_cms.media'::regclass`);
  for (const row of foreignKeys.rows) {
    if (row.nspname !== "arnaud_cms" || Number(row.width) !== 1 || row.guarded !== true) {
      blockers.push("A Media relationship lacks the reservation guard; saved-use evidence is incomplete.");
      continue;
    }
    if ((row.relname === "payload_locked_documents_rels" || row.relname === "media_imports") && row.attname === "media_id") continue;
    const used = await db.execute(sql`select exists(select 1 from ${table(String(row.relname))} where ${sql.identifier(String(row.attname))}=${id}::uuid) as used`);
    if (used.rows[0]?.used !== false) blockers.push(`A saved relationship exists in ${String(row.relname)}.`);
  }
  const identityGuard = await db.execute(sql`select exists(select 1 from pg_trigger t join pg_proc p on p.oid=t.tgfoid
    where t.tgrelid='arnaud_cms.media'::regclass and t.tgname='arnaud_media_deletion_identity'
      and t.tgenabled in ('O','A') and p.proname='guard_media_deletion_identity') as guarded`);
  if (identityGuard.rows[0]?.guarded !== true) blockers.push("The Media identity reservation guard is missing.");
  const imports = await db.execute(sql`select arnaud_cms.media_has_import(${id}::uuid) as used`);
  if (imports.rows[0]?.used !== false) blockers.push("Operator import/provenance records require separate retention review.");
  if (names.has("payload_jobs")) {
    if ((await db.execute(sql`select exists(select 1 from arnaud_cms.payload_jobs) as used`)).rows[0]?.used !== false) blockers.push("Native job history or active jobs exist; task ownership cannot be proven here.");
  }
  return { media, blockers };
}

export function mediaDeletionRepository(payload: Payload, actor: string): DeletionRepository {
  const db = payload.db.drizzle as DB;
  const same = (current: ManagedOriginal, manifest: DeletionManifest) => {
    if (current.fingerprint !== manifest.media.fingerprint) throw new Error("Media metadata changed. Inspect and confirm again.");
  };
  return {
    inspect: id => db.transaction(async transaction => {
      const tx = transaction as unknown as DB;
      await tx.execute(sql`set local statement_timeout='5s'`);
      return inspectMediaDeletion(tx, id, actor);
    }),
    async reserve(manifest, requestedActor) {
      if (requestedActor !== actor) throw new Error("Deletion actor changed.");
      await db.transaction(async transaction => {
        const tx = transaction as unknown as DB;
        await tx.execute(sql`set local statement_timeout='5s'`);
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('arnaud_cms.media_links', 0))`);
        const current = await inspectMediaDeletion(tx, manifest.media.id, actor, true);
        same(current.media, manifest);
        if (current.blockers.length) throw new Error(current.blockers.join(" "));
        await tx.execute(sql`insert into arnaud_cms.media_deletion_intents(media_id,actor_id,manifest,phase)
          values(${manifest.media.id}::uuid,${actor}::uuid,${JSON.stringify(manifest)}::jsonb,'reserved')`);
      });
    },
    async objectsRemoved(id) {
      const result = await db.execute(sql`update arnaud_cms.media_deletion_intents set phase='objects-removed',updated_at=now()
        where media_id=${id}::uuid and phase='reserved' returning media_id`);
      if (result.rows.length !== 1) throw new Error("Deletion reservation changed; reconcile before continuing.");
    },
    async finish(manifest) {
      await db.transaction(async transaction => {
        const tx = transaction as unknown as DB;
        await tx.execute(sql`set local statement_timeout='5s'`);
        const intent = await tx.execute(sql`select manifest,phase from arnaud_cms.media_deletion_intents where media_id=${manifest.media.id}::uuid for update`);
        if (intent.rows[0]?.phase !== "objects-removed" || manifestDigest(intent.rows[0].manifest as DeletionManifest) !== manifestDigest(manifest)) throw new Error("Verified object-removal receipt required.");
        const current = await inspectMediaDeletion(tx, manifest.media.id, actor, true);
        same(current.media, manifest);
        if (current.blockers.some(reason => !reason.startsWith("A deletion reservation already exists."))) throw new Error("Saved-use evidence changed; retain the reservation for reconciliation.");
        // Exact, reserved native metadata only. Do NOT invoke the upload
        // plugin's generic delete hook (it would issue another unguarded S3 delete).
        await tx.execute(sql`delete from arnaud_cms.payload_locked_documents where id in
          (select parent_id from arnaud_cms.payload_locked_documents_rels where media_id=${manifest.media.id}::uuid)`);
        await tx.execute(sql`delete from arnaud_cms.media where id=${manifest.media.id}::uuid`);
        await tx.execute(sql`update arnaud_cms.media_deletion_intents set phase='complete',updated_at=now() where media_id=${manifest.media.id}::uuid`);
      });
    },
  };
}
