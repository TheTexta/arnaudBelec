import type { PoolClient } from "pg";
import { CmsError } from "./database";
import type { Doc } from "./model";
import { mediaId } from "./site-access";
import { textField } from "./posts";

export function mergeVideoPage(original: unknown, next: unknown) {
  if (next === null) return null;
  return { ...(original && typeof original === "object" ? original : {}), ...(next && typeof next === "object" ? next : {}) };
}

export async function validateVideoPage(value: unknown, db: PoolClient, publishing = true): Promise<Doc | null> {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new CmsError("Configure the Video page before publishing.", 400);
  const page = value as Doc;
  const heading = textField(page.heading, "Video page heading", 200);
  const intro = textField(page.intro, "Video page intro", 5000);
  const rows = page.orderedVideos ?? [];
  if (!Array.isArray(rows) || rows.length > 100) throw new CmsError("Choose at most 100 videos in the manual order.", 400);
  const ordered = rows.map(row => mediaId(row && typeof row === "object" && !Array.isArray(row) ? row.video : null));
  if (ordered.some(id => !id) || new Set(ordered).size !== ordered.length) throw new CmsError("Select a different published video for every manual-order row.", 400);
  const featured = mediaId(page.featuredVideo);
  if (page.featuredVideo != null && page.featuredVideo !== "" && !featured) throw new CmsError("Select a published featured video.", 400);
  const ids = [...new Set([...ordered, ...(featured ? [featured] : [])])] as string[];
  if (publishing && ids.length) {
    const found = await db.query<{ id: string }>("select id from arnaud_cms.videos where id = any($1::uuid[]) and _status = 'published'", [ids]);
    if (found.rows.length !== ids.length) throw new CmsError("Every featured and ordered video must currently be published. Remove unavailable selections before publishing settings.", 400);
  }
  return { heading, intro, featuredVideo: featured, orderedVideos: ordered.map(video => ({ video })) };
}
