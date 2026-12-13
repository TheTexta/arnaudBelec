import type { PoolClient } from "pg";
import { newsletterEnvironment } from "./config";

// The publication command calls this only when first_published_at transitions
// from null, after writing the published post, on its existing transaction client.
// Never call from drafts, autosaves, restores, edits, republish or backfill.
export async function queueFirstPublication(db: PoolClient, id: string): Promise<void> {
  if (!newsletterEnvironment()) return;
  // Stable first-publication key, not a version/content copy. ON CONFLICT is safe
  // under concurrent publication; rollback removes the outbox along with the post.
  // Settings are checked in that same statement/transaction, not a pooled read.
  // Database failures must abort publication rather than silently lose its outbox.
  await db.query(`insert into arnaud_cms.newsletter_deliveries (id, publication_key, post_id, status, created_at, updated_at)
    select gen_random_uuid(), $2, p.id, 'queued', now(), now() from arnaud_cms.posts p
    where p.id=$1::uuid and p._status='published' and p.first_published_at is not null
      and exists (select 1 from arnaud_cms.site_settings where _status='published' and newsletter_enabled=true)
    on conflict (publication_key) do nothing`, [id, `first:${id}`]);
}
