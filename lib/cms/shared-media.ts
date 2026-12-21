import "server-only";
import type { Pool, PoolClient } from "pg";
import { createMediaServer } from "../dextery-media/dextery-server";
import { sharedAssetId, sharedNodeSelection, sharedPublicUrl, type SharedPlayback, type SharedSelection } from "../dextery-media/placements";
import { CmsError, getPool } from "./database";
import type { Doc, Kind } from "./model";

export const sharedMediaEnabled = () => process.env.DEXTERY_MEDIA_ENABLED === "true";
type Collection = Exclude<Kind, "site-settings">;
const table = "arnaud_cms.shared_media_publications";

export function sharedMediaServer() {
  if (!sharedMediaEnabled()) throw new CmsError("Shared media is disabled.", 404);
  try {
    return createMediaServer({ origin: process.env.DEXTERY_MEDIA_ORIGIN ?? "", token: process.env.DEXTERY_MEDIA_TOKEN ?? "" });
  } catch {
    throw new CmsError("Shared media is not configured.", 503);
  }
}

function sharedSelections(kind: Kind, doc: Doc, includeInactive = false) {
  if (kind === "site-settings") return [];
  const inline: SharedSelection[] = [];
  let count = 0;
  function scan(value: unknown, depth = 0) {
    if (!value || typeof value !== "object" || ++count > 10_000 || depth > 100) return;
    const node = value as Doc;
    const selection = sharedNodeSelection(node);
    if (selection) inline.push(selection);
    if (Array.isArray(node.children)) node.children.forEach(child => scan(child, depth + 1));
  }
  scan((doc.body as Doc | null | undefined)?.root);
  const id = sharedAssetId(doc.sharedFilm);
  const selections = new Map<string, SharedSelection>();
  for (const item of id && (includeInactive || kind === "fashion-projects" || kind === "videos" && doc.videoSource === "shared")
    ? [...inline, { id, kind: "video" } as const] : inline) {
    const previous = selections.get(item.id);
    if (previous && previous.kind !== item.kind) throw new CmsError("Choose this asset again from the shared media library.", 400);
    selections.set(item.id, item);
  }
  if (selections.size > 12) throw new CmsError("Use at most 12 distinct shared assets in this document.", 400);
  return [...selections.values()];
}

export function checkSharedDraft(kind: Kind, doc: Doc, previous: Doc) {
  const next = sharedSelections(kind, doc, true);
  if (sharedMediaEnabled()) return;
  if (kind === "videos" && doc.videoSource === "shared" && previous.videoSource !== "shared") throw new CmsError("Shared media is disabled.", 400);
  if (!next.length) return;
  const prior = new Map(sharedSelections(kind, previous, true).map(item => [item.id, item.kind]));
  if (next.some(item => prior.get(item.id) !== item.kind)) throw new CmsError("Shared media is disabled.", 400);
}

async function withMediaDeadline<T>(task: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([task, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Media service took too long.")), 6000);
    })]);
  } finally { clearTimeout(timer); }
}

async function readySelections(items: SharedSelection[]) {
  if (!items.length) return;
  const server = sharedMediaServer();
  await Promise.all(items.map(async ({ id, kind }) => {
    try {
      const asset = await withMediaDeadline(server.get(id));
      if (asset.id === id && asset.kind === kind && asset.project === "arnaud" && ["ready", "published"].includes(asset.status)) return;
    } catch (reason) {
      const status = (reason as { status?: number }).status;
      if (status !== 404 && status !== 410) throw new CmsError("Shared media could not be verified. Try publishing again.", 503);
    }
    throw new CmsError("Shared media must finish processing before publishing. Replace any unavailable asset.", 400);
  }));
}

export async function stageSharedMedia(db: PoolClient, kind: Kind, doc: Doc, previous: Doc | null, publishing: boolean) {
  if (kind === "site-settings") return false;
  const next = publishing ? sharedSelections(kind, doc) : [];
  const prior = previous ? sharedSelections(kind, previous) : [];
  if (!sharedMediaEnabled()) {
    if (prior.length || next.length) throw new CmsError("Enable shared media to change this publication.", 503);
    return false;
  }
  if (!prior.length && !next.length) return false;
  const id = String(doc.id);
  const assets = next.map(item => item.id);
  await readySelections(next);
  await db.query(`UPDATE ${table} SET desired = false, confirmed = false, playback_url = NULL, poster_url = NULL
    WHERE collection = $1 AND document_id = $2 AND desired AND NOT (asset_id = ANY($3::uuid[]))`, [kind, id, assets]);
  for (const item of next) {
    // The revision is reserved by the same transaction as the published row.
    // An unchanged asset keeps its placement; a withdrawn one gets a new ref.
    const reference = `arnaud:${kind}:${id}:${doc.editRevision}:${item.id}`;
    await db.query(`INSERT INTO ${table} (collection, document_id, asset_id, kind, reference, desired)
      VALUES ($1, $2, $3, $4, $5, true) ON CONFLICT (collection, document_id, asset_id) WHERE desired DO NOTHING`,
    [kind, id, item.id, item.kind, reference]);
  }
  return true;
}

export async function hasPendingSharedMedia(db: Pool | PoolClient, kind: Kind, id: string) {
  if (kind === "site-settings") return false;
  if (!sharedMediaEnabled()) {
    // A flag-off deployment can precede the migration. Once installed, pending
    // withdrawals must still survive an attempt to permanently delete a post.
    const { rows } = await db.query<{ installed: boolean }>("SELECT to_regclass($1) IS NOT NULL AS installed", [table]);
    if (!rows[0]?.installed) return false;
  }
  const { rowCount } = await db.query(`SELECT 1 FROM ${table}
    WHERE collection = $1 AND document_id = $2 AND NOT confirmed LIMIT 1`, [kind, id]);
  return rowCount === 1;
}

type Publication = {
  asset_id: string;
  kind: SharedSelection["kind"];
  reference: string;
  desired: boolean;
  playback_url: string | null;
  poster_url: string | null;
  filename: string | null;
};

export async function syncSharedMedia(kind: Collection, id: string) {
  const server = sharedMediaServer();
  const db = getPool();
  const { rows } = await db.query<Publication>(`SELECT * FROM ${table}
    WHERE collection = $1 AND document_id = $2 AND NOT confirmed ORDER BY desired, reference LIMIT 24`, [kind, id]);
  // No SQL transaction holds a connection during remote calls. Remote reference
  // tombstones prevent a delayed grant from reviving a withdrawn ref; the CAS
  // keeps stale acknowledgement from replacing newer desired state locally.
  for (const item of rows) {
    try {
      const asset = await withMediaDeadline(item.desired ? server.publish(item.asset_id, item.reference) : server.unpublish(item.asset_id, item.reference));
      if (asset.id !== item.asset_id || asset.kind !== item.kind || asset.project !== "arnaud") continue;
      const active = Array.isArray(asset.references) && asset.references.includes(item.reference);
      if (active !== item.desired || (!item.desired && asset.status === "published" && !Array.isArray(asset.references))) continue;
      const playback = item.desired ? sharedPublicUrl(asset.playbackUrl, item.asset_id, item.kind === "video") : null;
      if (item.desired && (asset.status !== "published" || !playback)) continue;
      await db.query(`UPDATE ${table} SET confirmed = true, playback_url = $3, poster_url = $4, filename = $5
        WHERE reference = $1 AND desired = $2 AND NOT confirmed`, [
        item.reference, item.desired, playback, playback ? sharedPublicUrl(asset.posterUrl, item.asset_id) : null,
        item.desired && typeof asset.filename === "string" ? asset.filename.slice(0, 255) : null,
      ]);
    } catch (reason) {
      // A permanently removed asset already denies public playback.
      if (!item.desired && (reason as { status?: number }).status === 410) {
        await db.query(`UPDATE ${table} SET confirmed = true WHERE reference = $1 AND NOT desired`, [item.reference]);
      }
      // The durable row stays pending if the operation couldn't be confirmed.
    }
  }
  const { rowCount } = await db.query(`SELECT 1 FROM ${table}
    WHERE collection = $1 AND document_id = $2 AND NOT confirmed LIMIT 1`, [kind, id]);
  return rowCount === 1;
}

export async function sharedPublications(kind: Collection, documents: Doc[]) {
  const result = new Map<string, SharedPlayback>();
  if (!sharedMediaEnabled()) return result;
  const ids = documents.filter(doc => doc._status === "published" && sharedSelections(kind, doc).length).flatMap(doc => sharedAssetId(doc.id) ?? []);
  if (!ids.length) return result;
  const { rows } = await getPool().query<Publication & { document_id: string }>(`SELECT * FROM ${table}
    WHERE collection = $1 AND document_id = ANY($2::uuid[]) AND desired AND confirmed`, [kind, ids]);
  for (const row of rows) {
    const url = sharedPublicUrl(row.playback_url, row.asset_id, row.kind === "video");
    if (!url) continue;
    const poster = sharedPublicUrl(row.poster_url, row.asset_id);
    result.set(`${row.document_id}/${row.asset_id}`, {
      id: row.asset_id, kind: row.kind, url, ...(poster ? { poster } : {}), label: row.filename || `Shared ${row.kind}`,
    });
  }
  return result;
}
