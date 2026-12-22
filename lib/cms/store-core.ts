import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { Kind, Doc, Command } from "./model";
import { settingsArrays, tables, type Field } from "./store-schema";

type Dependencies = {
  getPool: () => Pool;
  CmsError: new (message: string, status: number) => Error;
  validateDocument: (db: PoolClient, kind: Kind, data: Doc, publishing: boolean) => Promise<Doc>;
  queueFirstPublication: (db: PoolClient, id: string) => Promise<unknown>;
  sharedMedia?: {
    enabled: () => boolean;
    checkDraft: (kind: Kind, doc: Doc, previous: Doc) => void;
    stage: (db: PoolClient, kind: Kind, doc: Doc, live: Doc | null, publishing: boolean) => Promise<boolean>;
    pending: (db: PoolClient, kind: Kind, id: string) => Promise<boolean>;
  };
};
type Row = Record<string, unknown>;
type Schema = (typeof tables)[Kind];
const uuid = (value: unknown): value is string => typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const object = (value: unknown): value is Doc => value !== null && typeof value === "object" && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const sqlTable = (name: string) => `arnaud_cms."${name}"`;
const column = (name: string) => `"${name}"`;
const get = (data: Doc, path: string): unknown => path.split(".").reduce<unknown>((value, key) => object(value) ? value[key] : undefined, data);
function set(data: Doc, path: string, value: unknown) {
  const keys = path.split(".");
  let target = data;
  for (const key of keys.slice(0, -1)) {
    if (!object(target[key])) target[key] = {};
    target = target[key] as Doc;
  }
  target[keys.at(-1)!] = value;
}
const date = (value: unknown) => value instanceof Date ? value.toISOString() : value;
const metadata: Field[] = [["editRevision", "edit_revision"], ["_status", "_status"], ["createdAt", "created_at"], ["updatedAt", "updated_at"]];

// The injected seam is for offline SQL integration tests; production binds it
// exactly once in store.ts. Authentication/origin checks belong to the caller.
export function createDocumentStore(deps: Dependencies) {
  function fail(message: string, status: number): never { throw new deps.CmsError(message, status); }
  function unavailable(error: unknown): never {
    // The introduction-only fallback distinguishes connectivity from access
    // failures. Keep the short error code, never SQL text or driver details.
    const safe = new deps.CmsError("Content storage is unavailable. Try again later.", 503);
    if (error instanceof Error && "code" in error && typeof error.code === "string" && /^[A-Z0-9_]{1,32}$/.test(error.code)) {
      Object.assign(safe, { code: error.code });
    }
    throw safe;
  }
  function schemaFor(kind: Kind): Schema {
    if (!Object.hasOwn(tables, kind)) fail("Select a supported content type.", 400);
    return tables[kind];
  }
  function revision(value: unknown) {
    const number = Number(value);
    if (value == null || !Number.isSafeInteger(number) || number < 0 || number >= Number.MAX_SAFE_INTEGER) fail("The saved revision is invalid.", 503);
    return number;
  }
  function checkId(kind: Kind, id: unknown) {
    if (kind === "site-settings" ? id !== "site-settings" : !uuid(id)) fail("Select a saved document.", 400);
  }
  async function transaction<T>(readOnly: boolean, run: (db: PoolClient) => Promise<T>): Promise<T> {
    let db: PoolClient;
    try { db = await deps.getPool().connect(); }
    catch (error) { return unavailable(error); }
    try {
      await db.query(readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
      const result = await run(db);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK").catch(() => undefined);
      if (error instanceof deps.CmsError) throw error;
      const code = object(error) || error instanceof Error ? (error as { code?: string }).code : undefined;
      if (code === "23505") fail("This URL or saved row is already in use.", 409);
      if (["23503", "23502", "22P02", "22003"].includes(code ?? "")) fail("A selected value is invalid or no longer available.", 400);
      if (["40001", "40P01", "55P03"].includes(code ?? "")) fail("This document changed or is busy. Reload before trying again.", 409);
      if (readOnly) return unavailable(error);
      return fail("Content could not be read or saved. Reload before trying again.", 503);
    } finally {
      db.release();
    }
  }
  function decode(schema: Schema, row: Row, version: boolean, id: string, isLive: boolean): Doc {
    const doc: Doc = { id, isLive };
    for (const [path, name] of [...schema.fields, ...metadata]) {
      const value = row[version ? `version_${name}` : name];
      set(doc, path, path === "editRevision" ? revision(value ?? 0) : date(value ?? null));
    }
    for (const path of schema.relationships) doc[path] = [];
    if (version) {
      doc.versionId = String(row.id);
      doc.versionDate = date(row.created_at);
      doc.autosave = row.autosave === true;
    }
    return doc;
  }
  async function children(db: PoolClient, schema: Schema, entries: { row: Row; doc: Doc }[], version: boolean) {
    if (!entries.length) return;
    const byId = new Map(entries.map(entry => [String(entry.row.id), entry.doc]));
    const ids = [...byId.keys()];
    const rels = await db.query(`SELECT parent_id, path, media_id FROM ${sqlTable(`${version ? schema.versions : schema.main}_rels`)} WHERE parent_id = ANY($1::uuid[]) ORDER BY "order" ASC NULLS LAST, id ASC`, [ids]);
    for (const rel of rels.rows) {
      const path = String(rel.path).replace(version ? /^version\./ : /$^/, "");
      if ((schema.relationships as readonly string[]).includes(path) && rel.media_id != null) (byId.get(String(rel.parent_id))![path] as string[]).push(String(rel.media_id));
    }
    if (schema !== tables["site-settings"]) return;
    for (const array of settingsArrays) {
      for (const { doc } of entries) set(doc, array.path, []);
      const rows = await db.query(`SELECT * FROM ${sqlTable(version ? array.versions : array.main)} WHERE _parent_id = ANY($1::uuid[]) ORDER BY _order ASC, id ASC`, [ids]);
      for (const row of rows.rows) {
        const item: Doc = { id: String(version ? row._uuid ?? row.id : row.id) };
        for (const [path, name] of array.fields) set(item, path, row[name] ?? null);
        (get(byId.get(String(row._parent_id))!, array.path) as Doc[]).push(item);
      }
    }
  }
  async function mainRows(db: PoolClient, kind: Kind, id?: string, lock = false, live = false) {
    const schema = schemaFor(kind);
    const where = [id && kind !== "site-settings" ? "id = $1::uuid" : "", live ? "_status = 'published'" : ""].filter(Boolean);
    const result = await db.query(`SELECT * FROM ${sqlTable(schema.main)}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC NULLS LAST, id ASC${lock ? " FOR UPDATE" : ""}`, id && kind !== "site-settings" ? [id] : []);
    if (kind === "site-settings" && result.rows.length > 1) fail("Site settings has more than one saved document. Resolve this before editing.", 503);
    return result.rows as Row[];
  }
  async function versions(db: PoolClient, kind: Kind, ids?: string[], latest = false) {
    const schema = schemaFor(kind);
    if (ids && !ids.length && kind !== "site-settings") return [];
    const global = kind === "site-settings";
    const parent = global ? "" : "parent_id, ";
    const max = global ? "OVER ()" : "OVER (PARTITION BY parent_id)";
    const result = await db.query(`SELECT ${latest && !global ? "DISTINCT ON (parent_id)" : ""} *, max(version_edit_revision) ${max} AS current_revision FROM ${sqlTable(schema.versions)}${global ? "" : " WHERE parent_id = ANY($1::uuid[])"} ORDER BY ${latest ? parent : ""}${latest ? "latest DESC NULLS LAST, " : ""}created_at DESC, version_edit_revision DESC NULLS LAST, id DESC${global && latest ? " LIMIT 1" : ""}`, global ? [] : [ids]);
    return result.rows as Row[];
  }
  async function readDocuments(kind: Kind, mode: "live" | "edit", id?: string): Promise<Doc[]> {
    const schema = schemaFor(kind);
    if (!["live", "edit"].includes(mode)) fail("Select a supported read mode.", 400);
    if (id !== undefined) checkId(kind, id);
    return transaction(true, async db => {
      const mains = await mainRows(db, kind, id, false, mode === "live");
      const entries = mains.map(row => ({ row, doc: decode(schema, row, false, kind === "site-settings" ? kind : String(row.id), row._status === "published") }));
      await children(db, schema, entries, false);
      if (mode === "live") return entries.map(entry => entry.doc);
      const history = await versions(db, kind, mains.map(row => String(row.id)), true);
      const drafts = history.map(row => {
        const main = kind === "site-settings" ? mains[0] : mains.find(main => main.id === row.parent_id);
        const doc = decode(schema, row, true, kind === "site-settings" ? kind : String(row.parent_id), main?._status === "published");
        doc.editRevision = Math.max(revision(row.current_revision ?? 0), revision(main?.edit_revision ?? 0));
        return { row, doc };
      });
      await children(db, schema, drafts, true);
      if (kind === "site-settings" && !entries.length) return drafts.map(entry => entry.doc);
      const byId = new Map(drafts.map(entry => [entry.doc.id, entry.doc]));
      return entries.map(entry => byId.get(entry.doc.id) ?? entry.doc);
    });
  }
  async function readHistory(kind: Kind, id: string): Promise<Doc[]> {
    const schema = schemaFor(kind);
    checkId(kind, id);
    return transaction(true, async db => {
      const mains = await mainRows(db, kind, id);
      if (!mains.length && kind !== "site-settings") return [];
      const rows = await versions(db, kind, mains.map(row => String(row.id)));
      const entries = rows.map(row => ({ row, doc: decode(schema, row, true, id, mains[0]?._status === "published") }));
      await children(db, schema, entries, true);
      return entries.map(entry => entry.doc);
    });
  }
  function editable(schema: Schema, data: Doc): Doc {
    const result: Doc = {};
    for (const [path] of schema.fields) {
      if (path === "firstPublishedAt") continue;
      const parts = path.split(".");
      for (let i = 1; i < parts.length; i++) {
        const group = get(data, parts.slice(0, i).join("."));
        if (group !== undefined && group !== null && !object(group)) fail("Submit an editor field group.", 400);
      }
      const value = get(data, path);
      const cleared = parts.slice(0, -1).some((_, i) => get(data, parts.slice(0, i + 1).join(".")) === null);
      if (value !== undefined || cleared) set(result, path, cleared ? null : value);
    }
    for (const path of schema.relationships) if (path !== "mediaReferences" && data[path] !== undefined) result[path] = data[path];
    if (schema === tables["site-settings"]) {
      for (const { path } of settingsArrays) {
        if (get(data, path) !== undefined) set(result, path, get(data, path));
        else if (path.startsWith("videoPage.") && data.videoPage === null) set(result, path, []);
      }
    }
    return result;
  }
  function merge(before: Doc, after: Doc): Doc {
    const result = { ...before };
    for (const [key, value] of Object.entries(after)) result[key] = key !== "body" && object(value) && object(before[key]) ? merge(before[key], value) : value;
    return result;
  }
  function defaults(kind: Kind): Doc {
    if (kind !== "site-settings") return { title: "Untitled", excerpt: null, body: null, ...(kind !== "videos" ? { palette: { mode: "inherit" } } : {}) };
    return {
      intro: "A place for photographs, films and things in progress.", contactEmail: "arnaudnaudbel@protonmail.com", newsletterEnabled: false,
      homepage: { palette: { fluidA: "#ff278f", fluidB: "#ffe52f", background: "#c8e6ff" }, ...Object.fromEntries(["photography", "journal", "video", "fashion"].map(key => [key, { source: "none" }])) },
      socialLinks: [], colourPhotoIds: [], monochromePhotoIds: [], videoPage: { orderedVideos: [] },
    };
  }
  function checkCommand(kind: Kind, command: Command) {
    if (!object(command) || !["save", "autosave", "publish", "unpublish", "restore", "delete"].includes(command.action)) fail("Choose a supported editor action.", 400);
    if (!Number.isSafeInteger(command.revision) || command.revision < 0 || command.revision >= Number.MAX_SAFE_INTEGER) fail("Submit the saved revision.", 400);
    if (command.id !== undefined) checkId(kind, command.id);
    if (command.data !== undefined && !object(command.data)) fail("Submit an editor document.", 400);
    if (["unpublish", "restore", "delete"].includes(command.action) && command.data !== undefined) fail("This action does not accept replacement content.", 400);
    if (command.action === "restore" ? !uuid(command.versionId) : command.versionId !== undefined) fail("Select a saved version for Restore only.", 400);
    if (kind !== "site-settings" && !command.id && ["unpublish", "restore", "delete"].includes(command.action)) fail("Select a saved document.", 400);
    if (command.action === "delete" && (kind !== "posts" || typeof command.confirmationTitle !== "string" || !command.confirmationTitle.length || command.confirmationTitle.length > 200)) fail("Confirm the exact saved post title.", 400);
    if (command.action !== "delete" && command.confirmationTitle !== undefined) fail("Title confirmation is only for deletion.", 400);
  }
  async function persistChildren(db: PoolClient, schema: Schema, doc: Doc, id: string, version: boolean) {
    const relTable = sqlTable(`${version ? schema.versions : schema.main}_rels`);
    await db.query(`DELETE FROM ${relTable} WHERE parent_id = $1::uuid`, [id]);
    for (const path of schema.relationships) {
      const ids = doc[path] ?? [];
      if (!Array.isArray(ids) || ids.some(id => !uuid(id))) fail(`Select saved media for ${path}.`, 400);
      if (ids.length) await db.query(`INSERT INTO ${relTable} (parent_id, path, media_id, "order") SELECT $1::uuid, $2, value::uuid, ordinality::integer FROM unnest($3::text[]) WITH ORDINALITY AS items(value, ordinality)`, [id, version ? `version.${path}` : path, ids]);
    }
    if (schema !== tables["site-settings"]) return;
    for (const array of settingsArrays) {
      const table = sqlTable(version ? array.versions : array.main);
      await db.query(`DELETE FROM ${table} WHERE _parent_id = $1::uuid`, [id]);
      const rows = get(doc, array.path) ?? [];
      if (!Array.isArray(rows) || rows.some(row => !object(row))) fail("Submit saved settings array rows.", 400);
      const seen = new Set<string>();
      const encoded = rows.map((row: Doc, index: number) => {
        const logicalId = row.id ?? randomUUID();
        if (typeof logicalId !== "string" || !logicalId.length || logicalId.length > 200 || seen.has(logicalId)) fail("Settings rows need distinct saved row IDs.", 400);
        seen.add(logicalId);
        row.id = logicalId;
        return {
          _order: index + 1, id: version ? randomUUID() : logicalId, ...(version ? { _uuid: logicalId } : {}),
          ...Object.fromEntries(array.fields.map(([path, name]) => [name, get(row, path) ?? null])),
        };
      });
      if (!encoded.length) continue;
      const fields = [["_order", "integer"], ["id", version ? "uuid" : "text"], ...(version ? [["_uuid", "text"]] : []), ...array.fields.map(([, name]) => [name, name === "video_id" ? "uuid" : "text"])];
      const names = fields.map(([name]) => column(name));
      await db.query(`INSERT INTO ${table} (_parent_id, ${names.join(", ")}) SELECT $1::uuid, ${names.join(", ")} FROM jsonb_to_recordset($2::jsonb) AS rows(${fields.map(([name, type]) => `${column(name)} ${type}`).join(", ")})`, [id, JSON.stringify(encoded)]);
    }
  }
  function writeFields(schema: Schema, doc: Doc, clearSharedFilm = false) {
    return [...schema.fields, ...metadata].filter(([path]) => path !== "sharedFilm" || doc.sharedFilm != null || clearSharedFilm || deps.sharedMedia?.enabled());
  }
  async function persistMain(db: PoolClient, schema: Schema, doc: Doc, id: string, prior: Row | undefined) {
    const fields = writeFields(schema, doc, Boolean(prior && Object.hasOwn(prior, "shared_film_id")));
    const names = fields.map(([, name]) => name);
    const values = fields.map(([path]) => path === "body" ? JSON.stringify(get(doc, path) ?? null) : get(doc, path) ?? null);
    if (prior) {
      await db.query(`UPDATE ${sqlTable(schema.main)} SET ${names.map((name, i) => `${column(name)} = $${i + 2}`).join(", ")} WHERE id = $1::uuid`, [id, ...values]);
    } else {
      await db.query(`INSERT INTO ${sqlTable(schema.main)} (id, ${names.map(column).join(", ")}) VALUES ($1::uuid, ${values.map((_, i) => `$${i + 2}`).join(", ")})`, [id, ...values]);
    }
    await persistChildren(db, schema, doc, id, false);
  }
  async function persistVersion(db: PoolClient, schema: Schema, doc: Doc, id: string, autosave: boolean) {
    const global = schema === tables["site-settings"];
    const scope = global ? "" : " WHERE parent_id = $1::uuid";
    await db.query(`UPDATE ${sqlTable(schema.versions)} SET latest = false${scope}${global ? " WHERE" : " AND"} latest`, global ? [] : [id]);
    const versionId = randomUUID();
    const fields = writeFields(schema, doc);
    const names = ["id", ...(!global ? ["parent_id"] : []), ...fields.map(([, name]) => `version_${name}`), "latest", "autosave", "created_at", "updated_at"];
    const values = [versionId, ...(!global ? [id] : []), ...fields.map(([path]) => path === "body" ? JSON.stringify(get(doc, path) ?? null) : get(doc, path) ?? null), true, autosave, doc.updatedAt, doc.updatedAt];
    await db.query(`INSERT INTO ${sqlTable(schema.versions)} (${names.map(column).join(", ")}) VALUES (${values.map((_, i) => `$${i + 1}`).join(", ")})`, values);
    await persistChildren(db, schema, doc, versionId, true);
    return { ...doc, versionId, versionDate: doc.updatedAt, autosave };
  }
  async function writeDocument(kind: Kind, command: Command): Promise<Doc | null> {
    const schema = schemaFor(kind);
    checkCommand(kind, command);
    return transaction(false, async db => {
      const global = kind === "site-settings";
      // Same singleton lock used by the former native settings hooks, including
      // its first private save when no main row exists yet.
      if (global) await db.query("SELECT pg_advisory_xact_lock(617204, 1)");
      const mains = command.id || global ? await mainRows(db, kind, command.id, true) : [];
      const main = mains[0];
      if (command.id && !main && !global) fail("This document no longer exists.", 404);
      const id = main ? String(main.id) : randomUUID();
      const history = await versions(db, kind, [id], true);
      const latest = history[0];
      const currentRevision = Math.max(revision(main?.edit_revision ?? 0), revision(latest?.current_revision ?? 0));
      if (command.revision !== currentRevision) fail("This document changed in another tab. Reload before saving; history is retained.", 409);
      if (currentRevision >= Number.MAX_SAFE_INTEGER - 1 && command.action !== "delete") fail("The saved revision cannot be advanced safely.", 503);
      if (!main && !latest && ["restore", "unpublish", "delete"].includes(command.action)) fail("This document no longer exists.", 404);
      let source = latest ?? main;
      let sourceIsVersion = Boolean(latest);
      if (command.action === "restore") {
        const selected = await db.query(`SELECT * FROM ${sqlTable(schema.versions)} WHERE id = $1::uuid${global ? "" : " AND parent_id = $2::uuid"}`, global ? [command.versionId] : [command.versionId, id]);
        if (!selected.rows[0]) fail("That version does not belong to this document.", 404);
        source = selected.rows[0];
        sourceIsVersion = true;
      }
      const saved = source ? decode(schema, source, sourceIsVersion, global ? kind : id, main?._status === "published") : defaults(kind);
      if (source) await children(db, schema, [{ row: source, doc: saved }], sourceIsVersion);
      if (command.action === "delete") {
        if (main?._status !== "draft") fail("Unpublish this post before deleting it.", 409);
        if (saved.title !== command.confirmationTitle) fail("The saved title changed. Reload and confirm deletion again.", 409);
        if (await deps.sharedMedia?.pending(db, kind, id)) fail("Retry the shared media withdrawal before deleting this post.", 400);
        // Explicitly remove history even on old schemas whose FK used SET NULL.
        // Media and newsletter records are never deleted by this operation.
        await db.query("DELETE FROM arnaud_cms._posts_v WHERE parent_id = $1::uuid", [id]);
        await db.query("DELETE FROM arnaud_cms.posts WHERE id = $1::uuid", [id]);
        return null;
      }
      const publishing = command.action === "publish";
      const restoring = command.action === "restore";
      const merged = merge(editable(schema, saved), editable(schema, command.data ?? {}));
      const firstPublishedAt = date(main?.first_published_at ?? null);
      if (!global) {
        merged.slug ||= `${kind === "posts" ? "post" : "project"}-${id}`;
        if (restoring && firstPublishedAt) merged.slug = main!.slug;
        if (firstPublishedAt && merged.slug !== main!.slug) fail("A previously published URL cannot be changed.", 409);
      }
      // Only the validator may compute mediaReferences. Computed metadata from
      // saved history or request JSON cannot select status/revision/publication.
      const validated = await deps.validateDocument(db, kind, merged, publishing);
      const now = new Date().toISOString();
      const doc: Doc = {
        ...editable(schema, validated), mediaReferences: validated.mediaReferences ?? [],
        id: global ? kind : id, editRevision: currentRevision + 1,
        _status: publishing ? "published" : "draft",
        isLive: publishing || (command.action !== "unpublish" && main?._status === "published"),
        createdAt: date(main?.created_at ?? saved.createdAt) ?? now, updatedAt: now,
        ...(!global ? { firstPublishedAt: firstPublishedAt ?? (publishing ? now : null) } : {}),
      };
      deps.sharedMedia?.checkDraft(kind, doc, saved);
      const sharedMediaPending = (publishing || command.action === "unpublish") && await deps.sharedMedia?.stage(
        db, kind, doc, main?._status === "published" ? decode(schema, main, false, id, true) : null, publishing);
      // Return the same full shape that a subsequent normalized SQL read yields.
      for (const [path] of schema.fields) if (get(doc, path) === undefined) set(doc, path, null);
      for (const path of schema.relationships) if (doc[path] == null) doc[path] = [];
      if (global) for (const { path } of settingsArrays) if (get(doc, path) == null) set(doc, path, []);
      if (!global && firstPublishedAt) doc.slug = main!.slug;
      if (publishing || command.action === "unpublish" || (!main && !global)) {
        await persistMain(db, schema, doc, id, main);
      } else if (main) {
        // Never overwrite public content/status/relationships during a private
        // save or Restore. Only the optimistic concurrency token advances.
        await db.query(`UPDATE ${sqlTable(schema.main)} SET edit_revision = $2 WHERE id = $1::uuid`, [id, doc.editRevision]);
      }
      const result = await persistVersion(db, schema, doc, id, command.action === "autosave");
      if (kind === "posts" && publishing && !firstPublishedAt) await deps.queueFirstPublication(db, id);
      if (sharedMediaPending) return { ...result, sharedMediaPending };
      if (deps.sharedMedia?.enabled()) return { ...result, sharedMediaPending: await deps.sharedMedia.pending(db, kind, id) };
      return result;
    });
  }
  return { readDocuments, readHistory, writeDocument };
}
