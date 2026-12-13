import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { MEDIA_FORMATS, validateMedia } from "../blog/media";
import {
  descriptions, expansionEnabled, isMediaId, JOURNAL_PREFIX, liveMediaClause,
  MEDIA_HEADERS, MediaError, mediaJson, mediaRecord, originalKey, validFilename,
  type MediaDatabase, type MediaRow,
} from "./media-core";
import { canonicalMime, type MediaStorage, type UploadFile } from "./media-storage";
import { getMediaUsage } from "./media-usage";
import { mediaDeletionReview, mediaDeleteUnused } from "./media-deletion";

type Receipt = UploadFile & { version: 1; id: string; actor: string; scope: string; expires: number };
type Dependencies = {
  db: MediaDatabase;
  storage: () => MediaStorage;
  editor: (request: Request) => Promise<string | null>;
  env?: NodeJS.ProcessEnv;
};
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: MEDIA_HEADERS });
const failure = (error: unknown) => json({
  error: error instanceof MediaError ? error.message : "Media is temporarily unavailable. Retry after signing in.",
}, error instanceof MediaError ? error.status : 503);
const fields = (data: MediaRow, names: string[]) => {
  if (Object.keys(data).some(name => !names.includes(name))) throw new MediaError("Originals are immutable. Only the image description and caption can be edited.", 400);
};
function secret(env: NodeJS.ProcessEnv) {
  // Domain-separated from storage signatures. Rotating Arnaud's private R2
  // credential also invalidates outstanding upload receipts.
  const key = env.R2_SECRET_ACCESS_KEY;
  if (!key || key.length < 32) throw new MediaError("Media receipt signing is not configured.", 503);
  return createHmac("sha256", key).update("arnaudbelec-staging:cms:receipt-key:v1").digest();
}
function sign(receipt: Receipt, env: NodeJS.ProcessEnv) {
  const encoded = Buffer.from(JSON.stringify(receipt)).toString("base64url");
  return `${encoded}.${createHmac("sha256", secret(env)).update(`arnaud-cms-media-v1:${encoded}`).digest("base64url")}`;
}
function decode(value: unknown, actor: string, scope: string, env: NodeJS.ProcessEnv): Receipt {
  if (typeof value !== "string" || value.length > 4096) throw new MediaError("A valid upload receipt is required.", 400);
  try {
    const [encoded, signature, extra] = value.split(".");
    const expected = createHmac("sha256", secret(env)).update(`arnaud-cms-media-v1:${encoded}`).digest();
    const supplied = Buffer.from(signature ?? "", "base64url");
    if (extra || supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) throw new Error();
    const receipt = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Receipt;
    if (receipt.version !== 1 || !isMediaId(receipt.id) || receipt.actor !== actor || receipt.scope !== scope ||
      !Number.isSafeInteger(receipt.expires) || receipt.expires <= Date.now() ||
      receipt.expires > Date.now() + 6 * 60 * 60_000 || !validFilename(receipt.filename)) throw new Error();
    const format = validateMedia({ filename: receipt.filename, size: receipt.size });
    if (format.contentType !== receipt.mimeType) throw new Error();
    return receipt;
  } catch (error) {
    if (error instanceof MediaError && error.status === 503) throw error;
    throw new MediaError("This upload receipt expired or changed. Retain the original and start a new upload.", 409);
  }
}
function receiptMatches(row: MediaRow, receipt: Receipt) {
  return row.id === receipt.id && row.verified === true && row.upload_identity === receipt.id &&
    row.prefix === JOURNAL_PREFIX && row._objectkey === receipt.id && row.filename === receipt.filename &&
    Number(row.filesize) === receipt.size && row.mime_type === receipt.mimeType &&
    typeof row.sha256 === "string" && /^[a-f0-9]{64}$/.test(row.sha256);
}

/** The HTTP dispatcher authenticates editors and checks mutation origin first. */
export function createMediaService({ db, storage, editor, env = process.env }: Dependencies) {
  async function getMedia(ids: string[], scope: "live" | "edit") {
    if (env.ARNAUD_CMS_ENABLED !== "true") return [];
    const valid = [...new Set(ids.filter(isMediaId).map(id => id.toLowerCase()))];
    if (!valid.length) return [];
    const result = await db.query(`SELECT m.* FROM arnaud_cms.media m WHERE m.id = ANY($1::uuid[])
      ${scope === "live" ? `AND ${liveMediaClause(expansionEnabled(env))}` : ""}`, [valid]);
    const byId = new Map(result.rows.map(row => [row.id, mediaRecord(row)]));
    return valid.flatMap(id => byId.has(id) ? [byId.get(id)!] : []);
  }

  async function actor(request: Request) {
    const id = await editor(request);
    if (!id) throw new MediaError("Sign in to Arnaud’s admin.", 403);
    return id;
  }
  function uploadsEnabled() {
    if (env.ARNAUD_BLOG_UPLOADS_ENABLED !== "true") throw new MediaError("Journal uploads are not enabled.", 503);
  }
  async function reserve(request: Request) {
    uploadsEnabled();
    const actorId = await actor(request);
    const data = await mediaJson(request);
    fields(data, ["filename", "size", "mimeType"]);
    let format;
    try { format = validateMedia(data); }
    catch (error) { throw new MediaError((error as Error).message, 400); }
    if (canonicalMime(typeof data.mimeType === "string" ? data.mimeType : undefined) !== format.contentType) {
      throw new MediaError("The selected filename and format do not match.", 400);
    }
    const id = randomUUID();
    const base = format.filename.slice(0, format.filename.lastIndexOf("."))
      .normalize("NFKD").replace(/[^a-z0-9._ -]/gi, "-").replace(/^[. -]+/, "").slice(0, 150) || "original";
    const file = { filename: `${base}-${id}.${format.extension}`, size: format.size, mimeType: format.contentType };
    const adapter = storage();
    try {
      const receipt: Receipt = { ...file, id, version: 1, actor: actorId, scope: adapter.scope, expires: Date.now() + 6 * 60 * 60_000 };
      // Sign the receipt before minting a storage capability. No database row is
      // created until an independent read-back verifies the immutable object.
      const token = sign(receipt, env);
      const upload = await adapter.signPut(`${JOURNAL_PREFIX}/${id}/${file.filename}`, file);
      return json({ receipt: token, file: { id, ...file }, upload: { ...upload, method: "PUT" } }, 201);
    } finally { adapter.close?.(); }
  }
  async function complete(request: Request) {
    uploadsEnabled();
    const actorId = await actor(request);
    const data = await mediaJson(request);
    fields(data, ["receipt", "alt", "caption"]);
    const text = descriptions(data);
    const adapter = storage();
    try {
      const receipt = decode(data.receipt, actorId, adapter.scope, env);
      const previous = (await db.query("SELECT * FROM arnaud_cms.media WHERE id = $1::uuid", [receipt.id])).rows[0];
      if (previous) {
        if (!receiptMatches(previous, receipt)) throw new MediaError("This upload identity is already registered differently. Nothing was overwritten.", 409);
        return json({ doc: mediaRecord(previous), alreadyRegistered: true });
      }
      const observed = await adapter.verify(`${JOURNAL_PREFIX}/${receipt.id}/${receipt.filename}`, receipt);
      if (observed.size !== receipt.size || observed.mimeType !== receipt.mimeType ||
        !/^[a-f0-9]{64}$/.test(observed.sha256)) throw new MediaError("Original verification did not match its receipt.", 409);
      // Network reads finish before this atomic INSERT. Concurrent completion
      // retries converge on the same identity, without replacing an original.
      const result = await db.query(`INSERT INTO arnaud_cms.media
        (id, alt, caption, verified, sha256, upload_identity, prefix, _objectkey, url, filename, mime_type, filesize, width, height)
        VALUES ($1::uuid, $2, $3, true, $4, $1::text, $5, $1::text, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (id) DO NOTHING RETURNING *`, [
        receipt.id, text.alt, text.caption, observed.sha256, JOURNAL_PREFIX,
        `/api/cms/media/file/${encodeURIComponent(receipt.filename)}`, receipt.filename,
        observed.mimeType, observed.size, observed.width, observed.height,
      ]);
      const row = result.rows[0] ?? (await db.query("SELECT * FROM arnaud_cms.media WHERE id = $1::uuid", [receipt.id])).rows[0];
      if (!row || !receiptMatches(row, receipt) || row.sha256 !== observed.sha256) {
        throw new MediaError("Upload registration changed. The private original was retained for reconciliation.", 409);
      }
      return json({ doc: mediaRecord(row) }, result.rows.length ? 201 : 200);
    } finally { adapter.close?.(); }
  }
  async function list(request: Request) {
    const params = new URL(request.url).searchParams;
    const page = Math.max(1, Math.min(100_000, Number(params.get("page")) || 1)) | 0;
    const limit = Math.max(1, Math.min(100, Number(params.get("limit")) || 40)) | 0;
    const query = (params.get("q") ?? "").slice(0, 200);
    const kind = params.get("kind");
    if (kind && !["image", "video", "audio"].includes(kind)) throw new MediaError("Choose an image, video or audio filter.", 400);
    const values = [`%${query.replace(/[\\%_]/g, "\\$&")}%`, kind ? `${kind}/%` : "%", limit + 1, (page - 1) * limit];
    const { rows } = await db.query(`SELECT * FROM arnaud_cms.media
      WHERE (filename ILIKE $1 OR alt ILIKE $1 OR caption ILIKE $1) AND mime_type LIKE $2
      ORDER BY created_at DESC, id LIMIT $3 OFFSET $4`, values);
    return json({ docs: rows.slice(0, limit).map(mediaRecord), page, limit, hasNextPage: rows.length > limit,
      uploadsEnabled: env.ARNAUD_BLOG_UPLOADS_ENABLED === "true" });
  }
  async function update(request: Request, id: string) {
    const data = await mediaJson(request);
    fields(data, ["alt", "caption", "updatedAt"]);
    descriptions(data);
    if (!("alt" in data) && !("caption" in data)) throw new MediaError("Edit the image description or caption.", 400);
    if (data.updatedAt !== undefined && (typeof data.updatedAt !== "string" || !Number.isFinite(Date.parse(data.updatedAt)))) {
      throw new MediaError("Reload the current Media item before saving.", 409);
    }
    const values: unknown[] = [id];
    const edits = (["alt", "caption"] as const).filter(name => name in data).map(name => {
      values.push(data[name] ?? null);
      return `${name} = $${values.length}`;
    });
    let current = "";
    if (data.updatedAt !== undefined) { values.push(data.updatedAt); current = ` AND updated_at = $${values.length}::timestamptz`; }
    const { rows } = await db.query(`UPDATE arnaud_cms.media SET ${edits.join(", ")}, updated_at = now()
      WHERE id = $1::uuid${current} RETURNING *`, values);
    if (!rows[0]) throw new MediaError("This Media item changed or no longer exists. Reload before saving.", 409);
    return json({ doc: mediaRecord(rows[0]) });
  }
  async function handleMedia(request: Request, segments: string[]): Promise<Response> {
    try {
      if (env.ARNAUD_CMS_ENABLED !== "true") throw new MediaError("Media is not enabled.", 404);
      if (request.method === "DELETE" || segments.at(-1) === "delete-unused") return mediaDeleteUnused();
      if (!segments.length && request.method === "GET") return await list(request);
      if (segments.length === 1 && ["prepare", "upload"].includes(segments[0]) && request.method === "POST") return await reserve(request);
      if (segments.length === 1 && ["commit", "complete"].includes(segments[0]) && request.method === "POST") return await complete(request);
      if (!isMediaId(segments[0])) throw new MediaError("Select a Media item.", 400);
      const id = segments[0].toLowerCase();
      if (segments.length === 2 && segments[1] === "deletion-review" && request.method === "GET") return mediaDeletionReview();
      if (segments.length === 2 && segments[1] === "usage" && request.method === "GET") return json(await getMediaUsage(db, id, expansionEnabled(env)));
      if (segments.length === 1 && request.method === "GET") {
        const docs = await getMedia([id], "edit");
        if (!docs[0]) throw new MediaError("Media item not found.", 404);
        return json({ ...docs[0], uploadsEnabled: env.ARNAUD_BLOG_UPLOADS_ENABLED === "true" });
      }
      if (segments.length === 1 && request.method === "PATCH") return await update(request, id);
      throw new MediaError("This media operation is not available.", 405);
    } catch (error) { return failure(error); }
  }

  async function serve(request: Request, column: "id" | "filename", value: string) {
    try {
      if (env.ARNAUD_CMS_ENABLED !== "true" || (column === "id" ? !isMediaId(value) : !validFilename(value))) {
        return new Response(null, { status: 404, headers: MEDIA_HEADERS });
      }
      const { rows } = await db.query(`SELECT m.*, (${liveMediaClause(expansionEnabled(env))}) AS public_allowed
        FROM arnaud_cms.media m WHERE m.${column} = $1${column === "id" ? "::uuid" : ""} AND m.verified = true`, [value]);
      const row = rows[0];
      if (!row || ((column === "id" || row.public_allowed !== true) && !await editor(request))) {
        return new Response(null, { status: 404, headers: MEDIA_HEADERS });
      }
      if (typeof row.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(row.sha256) ||
        !Number.isSafeInteger(Number(row.filesize)) || Number(row.filesize) <= 0 ||
        typeof row.filename !== "string" || MEDIA_FORMATS[row.filename.split(".").pop()?.toLowerCase() ?? ""]?.contentType !== row.mime_type) {
        throw new MediaError("Original verification is unavailable.", 409);
      }
      const key = originalKey(row);
      const adapter = storage();
      try { return new Response(null, { status: 307, headers: { ...MEDIA_HEADERS, Location: await adapter.signGet(key) } }); }
      finally { adapter.close?.(); }
    } catch (error) { return failure(error); }
  }
  return {
    handleMedia, getMedia,
    serveMediaFile: (request: Request, filename: string) => serve(request, "filename", filename),
    serveMediaById: (request: Request, id: string) => serve(request, "id", id),
  };
}
