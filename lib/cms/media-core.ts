export const JOURNAL_PREFIX = "journal-native";
export const MEDIA_HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" };
export type MediaRow = Record<string, unknown>;
export interface MediaDatabase {
  query(text: string, values?: unknown[]): Promise<{ rows: MediaRow[] }>;
}
export class MediaError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export const isMediaId = (value: unknown): value is string =>
  typeof value === "string" && /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value);
export const expansionEnabled = (env: NodeJS.ProcessEnv) =>
  env.ARNAUD_CMS_ENABLED === "true" && env.ARNAUD_SITE_EXPANSION_ENABLED === "true";

/** Only the current published relationship index grants public access. */
export function liveMediaClause(expansion: boolean) {
  const tables = expansion ? ["posts", "videos", "fashion_projects", "site_settings"] : ["posts"];
  return `m.verified = true AND (${tables.map(table => `EXISTS (
    SELECT 1 FROM arnaud_cms.${table} d
    JOIN arnaud_cms.${table}_rels r ON r.parent_id = d.id
    WHERE d._status = 'published' AND r.path = 'mediaReferences' AND r.media_id = m.id
  )`).join(" OR ")})`;
}

export function mediaRecord(row: MediaRow): MediaRow {
  const names: Record<string, string> = { _objectkey: "_objectKey", thumbnail_u_r_l: "thumbnailURL" };
  return Object.fromEntries(Object.entries(row).map(([key, value]) => {
    const name = names[key] ?? key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
    return [name, value instanceof Date ? value.toISOString()
      : ["filesize", "width", "height"].includes(key) && value !== null ? Number(value) : value];
  }));
}

export function validFilename(filename: unknown): filename is string {
  return typeof filename === "string" && filename.length > 0 && filename.length <= 240 &&
    !/[\u0000-\u001f\u007f/\\]/.test(filename) && filename !== "." && filename !== "..";
}

/** DB identity, never a caller-supplied path. Supports retained operator imports. */
export function originalKey(row: MediaRow): string {
  const { id, prefix, filename, upload_identity: identity, _objectkey: key } = row;
  const native = isMediaId(key) && identity === key;
  const imported = isMediaId(id) && key === `large-originals/${id}` &&
    identity === id && filename === `${id}.mp4`;
  if (prefix !== JOURNAL_PREFIX || !validFilename(filename) || (!native && !imported)) {
    throw new MediaError("The original storage identity could not be confirmed.", 409);
  }
  return `${prefix}/${key}/${filename}`;
}

export async function mediaJson(request: Request): Promise<MediaRow> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new MediaError("Send a JSON command.", 400);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new MediaError("Send a JSON command.", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8192) {
        await reader.cancel();
        throw new MediaError("The media command is too large.", 413);
      }
      chunks.push(value);
    }
    const result: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error();
    return result as MediaRow;
  } catch (error) {
    if (error instanceof MediaError) throw error;
    throw new MediaError("Send a valid JSON command.", 400);
  } finally { reader.releaseLock(); }
}

export function descriptions(data: MediaRow) {
  for (const [name, limit] of [["alt", 500], ["caption", 1000]] as const) {
    if (data[name] !== undefined && data[name] !== null &&
      (typeof data[name] !== "string" || (data[name] as string).length > limit)) {
      throw new MediaError(`${name === "alt" ? "Image description" : "Caption"} must be at most ${limit} characters.`, 400);
    }
  }
  return { alt: data.alt ?? null, caption: data.caption ?? null };
}
