import { createHash, randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { MediaDatabase, MediaRow } from "./media-core";
import type { MediaStorage, UploadObservation } from "./media-storage";
import { createMediaService } from "./media-service";

export const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aYVQAAAAASUVORK5CYII=", "base64");
export const observed: UploadObservation = {
  sha256: createHash("sha256").update(png).digest("hex"), size: png.length, mimeType: "image/png", width: 1, height: 1,
};
export const actorId = "12345678-1234-4234-8234-123456789abc";
export async function mediaFixture(t: TestContext) {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  await pg.exec(`CREATE SCHEMA arnaud_cms;
    CREATE TABLE arnaud_cms.media (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), alt varchar, caption varchar, verified boolean DEFAULT false,
      sha256 varchar, upload_identity varchar UNIQUE, prefix varchar DEFAULT 'journal-native', _objectkey varchar,
      updated_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now(), url varchar, thumbnail_u_r_l varchar,
      filename varchar UNIQUE, mime_type varchar, filesize numeric, width numeric, height numeric
    );`);
  for (const table of ["posts", "videos", "fashion_projects", "site_settings"]) {
    const settings = table === "site_settings";
    const extra = settings ? ["ambient_audio_id", "homepage_photography_image_id", "homepage_journal_image_id", "homepage_video_image_id", "homepage_fashion_image_id"] :
      table === "posts" ? [] : ["cover_id", "film_id"];
    await pg.exec(`CREATE TABLE arnaud_cms.${table} (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title varchar, _status varchar DEFAULT 'draft',
      updated_at timestamptz DEFAULT now() ${extra.map(name => `, ${name} uuid`).join("")}
    );
    CREATE TABLE arnaud_cms._${table}_v (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), parent_id uuid, version_title varchar, version__status varchar DEFAULT 'draft',
      updated_at timestamptz DEFAULT now(), latest boolean DEFAULT false ${extra.map(name => `, version_${name} uuid`).join("")}
    );`);
    for (const name of [table, `_${table}_v`]) await pg.exec(`CREATE TABLE arnaud_cms.${name}_rels (
      id serial PRIMARY KEY, parent_id uuid NOT NULL REFERENCES arnaud_cms.${name}(id),
      path varchar NOT NULL, media_id uuid REFERENCES arnaud_cms.media(id)
    );`);
  }
  const calls: { sql: string; values: unknown[] }[] = [];
  const fail = new Set<string>();
  const db: MediaDatabase = { async query(sql, values = []) {
    calls.push({ sql, values });
    if ([...fail].some(part => sql.includes(part))) throw new Error("private-database-password");
    return pg.query<MediaRow>(sql, values);
  } };
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test", ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true",
    ARNAUD_BLOG_UPLOADS_ENABLED: "true", PAYLOAD_SECRET: "fixture-existing-secret-only-never-use-with-real-services",
  };
  const storageCalls: { action: string; key: string }[] = [];
  let scope = "fixture-private-storage", observation = observed, editor: string | null = actorId;
  let storageError: Error | null = null;
  const storage = (): MediaStorage => ({
    scope,
    async signPut(key, file) { storageCalls.push({ action: "put", key }); return { url: `https://private-storage.example.test/${key}`, headers: { "Content-Type": file.mimeType, "If-None-Match": "*", "Cache-Control": "private, no-store" } }; },
    async verify(key) { storageCalls.push({ action: "verify", key }); if (storageError) throw storageError; return observation; },
    async signGet(key) { storageCalls.push({ action: "get", key }); return `https://private-storage.example.test/${key}?signed=fixture`; },
  });
  const service = createMediaService({ db, env, storage, editor: async () => editor });
  async function media(changes: MediaRow = {}) {
    const id = randomUUID(), key = randomUUID();
    const row: MediaRow = {
      id, filename: `fixture-${id}.png`, mime_type: "image/png", filesize: png.length, verified: true,
      sha256: observed.sha256, upload_identity: key, prefix: "journal-native", _objectkey: key, width: 1, height: 1,
      alt: "Synthetic image", ...changes,
    };
    const names = Object.keys(row);
    await pg.query(`INSERT INTO arnaud_cms.media (${names.join(",")}) VALUES (${names.map((_, index) => `$${index + 1}`).join(",")})`, Object.values(row));
    return row;
  }
  async function use(table: string, id: string, options: { status?: string; version?: boolean; latest?: boolean; retained?: string; parent?: string | null; path?: string } = {}) {
    const name = options.version ? `_${table}_v` : table, prefix = options.version ? "version_" : "";
    const parent = options.parent === undefined ? randomUUID() : options.parent;
    const value = randomUUID();
    await pg.query(`INSERT INTO arnaud_cms.${name}(id,${prefix}title,${prefix}_status${options.version ? ",parent_id,latest" : ""}${options.retained ? `,${prefix}${options.retained}` : ""})
      VALUES ($1,'Synthetic saved use',$2${options.version ? ",$3,$4" : ""}${options.retained ? `,$${options.version ? 5 : 3}` : ""})`,
    [value, options.status ?? "draft", ...(options.version ? [parent, options.latest ?? false] : []), ...(options.retained ? [id] : [])]);
    if (!options.retained) await pg.query(`INSERT INTO arnaud_cms.${name}_rels(parent_id,path,media_id) VALUES ($1,$2,$3)`,
      [value, options.path ?? `${options.version ? "version." : ""}mediaReferences`, id]);
    return value;
  }
  const request = (segments: string[], method = "GET", body?: unknown) => service.handleMedia(new Request(
    `http://localhost/api/cms/media/${segments.join("/")}`, {
      method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    }), segments);
  return { pg, db, env, service, calls, fail, storageCalls, media, use, request,
    setEditor: (value: string | null) => { editor = value; },
    setScope: (value: string) => { scope = value; },
    setObservation: (value: UploadObservation) => { observation = value; },
    setStorageError: (value: Error | null) => { storageError = value; },
  };
}
