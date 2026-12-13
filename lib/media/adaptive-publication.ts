import type { Pool } from "pg";
import { effectiveVideoSource } from "./youtube";

export type AdaptiveDatabase = Pick<Pool, "query">;
export const adaptiveUuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
export const adaptiveReviewEnabled = (env: Record<string, string | undefined> = process.env) =>
  env.ARNAUD_CMS_ENABLED === "true" && env.ARNAUD_SITE_EXPANSION_ENABLED === "true";

async function read(database: AdaptiveDatabase, text: string, id: string, signal: AbortSignal) {
  signal.throwIfAborted();
  let abort: () => void = () => {};
  try {
    const stopped = new Promise<never>((_, reject) => {
      abort = () => reject(new Error("Publication metadata read stopped."));
      signal.addEventListener("abort", abort, { once: true });
    });
    const query = { text, values: [id], query_timeout: 15_000 };
    const result = await Promise.race([database.query(query), stopped]);
    signal.throwIfAborted();
    return result.rows[0] as Record<string, unknown> | undefined;
  } finally { signal.removeEventListener("abort", abort); }
}

// Postgres numeric values arrive as strings by default. Do not change pg's
// global parsers or round fractional/unsafe immutable values into valid evidence.
function numeric(value: unknown) {
  return typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.0+)?$/.test(value) ? Number(value) : value;
}

export async function readAdaptiveVideo(database: AdaptiveDatabase, id: string, signal: AbortSignal): Promise<Record<string, unknown> | null> {
  const video = await read(database, `
    SELECT v.id, v._status, v.video_source AS "videoSource", v.film_id AS film,
      v.edit_revision AS "editRevision",
      EXISTS (SELECT 1 FROM arnaud_cms.videos_rels r
        WHERE r.parent_id = v.id AND r.path = 'mediaReferences' AND r.media_id = v.film_id) AS referenced,
      EXISTS (SELECT 1 FROM arnaud_cms.media m
        WHERE m.id = v.film_id AND m.verified = true) AS "filmVerified"
    FROM arnaud_cms.videos v WHERE v.id = $1 LIMIT 1
  `, id, signal);
  return video ? { ...video, editRevision: numeric(video.editRevision) } : null;
}

export async function readAdaptiveMedia(database: AdaptiveDatabase, id: string, signal: AbortSignal): Promise<Record<string, unknown> | null> {
  const media = await read(database, `
    SELECT id, filename, mime_type AS "mimeType", filesize, verified, sha256,
      prefix, _objectkey AS "_objectKey", upload_identity AS "uploadIdentity"
    FROM arnaud_cms.media WHERE id = $1 LIMIT 1
  `, id, signal);
  return media ? { ...media, filesize: numeric(media.filesize) } : null;
}

export async function readAdaptiveChecksum(database: AdaptiveDatabase, id: string, signal: AbortSignal): Promise<Record<string, unknown> | null> {
  const media = await read(database, `
    SELECT id, verified, mime_type AS "mimeType", filesize, sha256
    FROM arnaud_cms.media WHERE id = $1 LIMIT 1
  `, id, signal);
  return media ? { ...media, filesize: numeric(media.filesize) } : null;
}

export function isPublishedAdaptiveFilm(video: Record<string, unknown> | null, videoId: string, mediaId: string) {
  return video?.id === videoId && video._status === "published" && video.film === mediaId &&
    effectiveVideoSource(video.videoSource, Boolean(video.film)) === "upload" &&
    video.referenced === true && video.filmVerified === true &&
    [null, undefined, "", "upload"].some(source => source === video.videoSource);
}

export function adaptiveVideoIdentity(video: Record<string, unknown> | null) {
  return JSON.stringify([video?.id, video?._status, video?.videoSource || null, video?.film, video?.editRevision, video?.referenced, video?.filmVerified]);
}
