import type { PoolClient } from "pg";
import { CmsError } from "./database";

export const projectCollections = { video: "videos", fashion: "fashion-projects" } as const;
export function siteExpansionEnabled(env: Record<string, string | undefined> = process.env) {
  return env.ARNAUD_CMS_ENABLED === "true" && env.ARNAUD_SITE_EXPANSION_ENABLED === "true";
}
export function requireSiteExpansion() {
  if (!siteExpansionEnabled()) throw new CmsError("The site expansion is not enabled.", 503);
}

export const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
// Authoring documents contain IDs, never populated records supplied by a client.
export const mediaId = (value: unknown): string | null => uuid(value) ? value.toLowerCase() : null;
export type MediaUse = { id: string; kind?: "image" | "video" | "audio" };
export async function validateSiteMedia(db: PoolClient, uses: MediaUse[], publishing: boolean): Promise<string[]> {
  const ids = [...new Set(uses.map(use => use.id))];
  if (ids.some(id => !uuid(id))) throw new CmsError("Select media from the Media library.", 400);
  if (!ids.length) return ids;
  const result = await db.query<{ id: string; verified: boolean; sha256: string | null; mimeType: string | null; alt: string | null }>(
    `select id, verified, sha256, mime_type as "mimeType", alt from arnaud_cms.media where id = any($1::uuid[])`, [ids],
  );
  const media = new Map(result.rows.map(item => [item.id, item]));
  for (const use of uses) {
    const item = media.get(use.id);
    if (!item || item.verified !== true || !/^[a-f0-9]{64}$/i.test(item.sha256 ?? "")) throw new CmsError("Use a verified original from the Media library.", 400);
    if (!item.mimeType || !/^(image|video|audio)\//.test(item.mimeType)) throw new CmsError("Select image, video or audio media from the Media library.", 400);
    if (use.kind && !item.mimeType.startsWith(`${use.kind}/`)) throw new CmsError(`Select ${use.kind} media for this field.`, 400);
    if (publishing && item.mimeType.startsWith("image/") && !item.alt?.trim()) throw new CmsError("Add an image description in the Media library before publishing.", 400);
  }
  return ids;
}
