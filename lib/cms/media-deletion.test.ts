import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { postgresAdapter, sql } from "@payloadcms/db-postgres";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { buildConfig, getPayload, handleEndpoints, type Payload } from "payload";
import { S3Client, DeleteObjectCommand, HeadObjectCommand, GetObjectCommand, ListObjectsV2Command, ListMultipartUploadsCommand } from "@aws-sdk/client-s3";
import { Posts } from "./posts";
import { Media, journalStorage } from "./media";
import { Videos, FashionProjects } from "./projects";
import { SiteSettings } from "./site-settings";
import { supabaseStrategy } from "./auth";
import { mediaDeletionRepository } from "./media-deletion-repository";
import { inspectDeletion, originalBlockers, type ManagedOriginal } from "./media-deletion-core";
import { deletionStorage } from "./media-deletion-storage";
import { up as deletionUp, down as deletionDown } from "../../migrations/20261212_130000_media_deletion_intents";
import type { Post } from "../../payload-types";

const origin = "http://localhost:3105";
const reserved = (error: unknown) => {
  const cause = (error as { cause?: Error }).cause;
  assert.match(cause?.message ?? String(error), /reserved for deletion/);
  return true;
};
const body = (media?: string): Post["body"] => ({ root: { type: "root", direction: null, format: "", indent: 0, version: 1, children: media
  ? [{ type: "upload", version: 3, relationTo: "media", value: media, fields: {} }]
  : [{ type: "paragraph", version: 1, children: [{ type: "text", text: "Synthetic text", version: 1 }] }] } });

test("unused Media cleanup uses complete SQL/history guards, native auth and conditional exact-object storage removal", { timeout: 90000 }, async t => {
  const env = { ...process.env }, fetch = globalThis.fetch;
  const pg = await PGlite.create();
  const server = new PGLiteSocketServer({ db: pg, port: 0, host: "127.0.0.1", maxConnections: 5 });
  await server.start();
  let payload: Payload | undefined;
  const bytes = Buffer.from("isolated synthetic original bytes");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const objects = new Map<string, { bytes: Buffer; etag: string }>();
  const commands: unknown[] = [];
  let activeUpload = false, loseDeleteResponse = false;
  const storage = t.mock.method(S3Client.prototype, "send", async (command: unknown) => {
    commands.push(command);
    const input = (command as { input: { Bucket: string; Key?: string; Prefix?: string; IfMatch?: string } }).input;
    assert.equal(input.Bucket, "arnaudbelec-staging");
    if (command instanceof ListObjectsV2Command) return { IsTruncated: false, Contents: [...objects.keys()].filter(key => key.startsWith(input.Prefix!)).map(Key => ({ Key })) };
    if (command instanceof ListMultipartUploadsCommand) return { IsTruncated: false, Uploads: activeUpload ? [{ Key: input.Prefix + "active.png", UploadId: "synthetic" }] : [] };
    const object = objects.get(input.Key!);
    if (command instanceof HeadObjectCommand) {
      if (!object) throw { name: "NotFound", $metadata: { httpStatusCode: 404 } };
      return { ETag: object.etag, ContentLength: object.bytes.length, ContentType: "image/png" };
    }
    if (command instanceof GetObjectCommand) {
      assert.equal(input.IfMatch, object?.etag);
      return { Body: Readable.from([object!.bytes]) };
    }
    if (command instanceof DeleteObjectCommand) {
      assert.equal(input.IfMatch, object?.etag);
      assert.match(input.Key!, /^journal-native\/[\da-f-]{36}\/synthetic-[\da-f-]+\.png$/);
      objects.delete(input.Key!);
      if (loseDeleteResponse) throw new Error("Synthetic lost conditional-delete response");
      return {};
    }
    assert.fail("Unexpected storage operation");
  });
  Object.assign(process.env, {
    ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", ARNAUD_CMS_ORIGIN: origin,
    ARNAUD_MEDIA_DELETION_ENABLED: "true", PAYLOAD_SECRET: "isolated-media-deletion-secret-not-for-real-services",
    SUPABASE_URL: "https://auth.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-only",
    R2_ACCOUNT_ID: "a".repeat(32), R2_ACCESS_KEY_ID: "synthetic-only", R2_SECRET_ACCESS_KEY: "synthetic-only",
    CMS_ACCESS_MODE: "legacy", DISABLE_PAYLOAD_HMR: "true",
  });
  try {
    payload = await getPayload({ config: buildConfig({
      secret: process.env.PAYLOAD_SECRET!, telemetry: false, graphQL: { disable: true }, typescript: { autoGenerate: false }, routes: { api: "/api/cms" },
      collections: [{ slug: "cms-users", auth: { disableLocalStrategy: true, strategies: [supabaseStrategy] }, fields: [{ name: "email", type: "email" }] }, { ...Posts, lockDocuments: false }, Media, Videos, FashionProjects],
      globals: [{ ...SiteSettings, lockDocuments: false }], plugins: journalStorage(false), editor: lexicalEditor(),
      db: postgresAdapter({ schemaName: "arnaud_cms", idType: "uuid", push: true, pool: { connectionString: `postgresql://postgres:postgres@${server.getServerConn()}/postgres`, max: 3 } }),
    }) });
    const cms = payload;
    (cms.db.pool as unknown as { _clients: { release: () => void }[] })._clients[0].release();
    await pg.exec(`create role arnaud_cms_owner superuser; create role arnaud_cms_runtime; create role anon; create role authenticated; create role service_role;
      create table arnaud_cms.media_imports(id uuid primary key, media_id uuid references arnaud_cms.media(id));
      grant usage on schema arnaud_cms to arnaud_cms_runtime;
      grant select on all tables in schema arnaud_cms to arnaud_cms_runtime;
      revoke all on arnaud_cms.media_imports from arnaud_cms_runtime;
      alter default privileges for role arnaud_cms_owner in schema arnaud_cms grant select,insert,update,delete on tables to arnaud_cms_runtime;`);
    await cms.db.drizzle.transaction(async db => {
      await db.execute(sql`set local role arnaud_cms_owner`);
      await deletionUp({ db } as unknown as Parameters<typeof deletionUp>[0]);
    });
    const grants = await pg.query<{ runtime: boolean; runtime_delete: boolean; browser: boolean }>(`select
      (has_table_privilege('arnaud_cms_runtime','arnaud_cms.media_deletion_intents','SELECT') and
       has_table_privilege('arnaud_cms_runtime','arnaud_cms.media_deletion_intents','INSERT') and
       has_table_privilege('arnaud_cms_runtime','arnaud_cms.media_deletion_intents','UPDATE')) as runtime,
      has_table_privilege('arnaud_cms_runtime','arnaud_cms.media_deletion_intents','DELETE') as runtime_delete,
      has_table_privilege('anon','arnaud_cms.media_deletion_intents','SELECT') as browser`);
    assert.deepEqual(grants.rows[0], { runtime: true, runtime_delete: false, browser: false });
    const identity = await cms.create({ collection: "cms-users", data: { email: "synthetic@example.test" } });
    process.env.SUPABASE_ADMIN_USER_IDS = identity.id;
    const user = { ...identity, collection: "cms-users" as const, _strategy: "supabase" };
    const token = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url")}.synthetic`;
    let granted = true;
    globalThis.fetch = async input => {
      const path = new URL(String(input)).pathname;
      if (path === "/auth/v1/user") return Response.json(identity);
      assert.equal(path, "/rest/v1/rpc/cms_has_access");
      return Response.json(granted);
    };
    const invoke = (id: string, action = "deletion-review", data?: unknown, headers: Record<string, string> = { Authorization: `Bearer ${token}`, Origin: origin }) => {
      const path = `/api/cms/media/${id}/${action}`;
      return handleEndpoints({ config: cms.config, path, request: new Request(`${origin}${path}`, { method: data === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", ...headers }, body: data === undefined ? undefined : JSON.stringify(data) }) });
    };
    const make = async () => {
      const upload = randomUUID(), filename = `synthetic-${upload}.png`;
      const media = await cms.db.create({ collection: "media", data: { filename, verified: true, sha256, filesize: bytes.length, mimeType: "image/png", prefix: "journal-native", _objectKey: upload, uploadIdentity: upload, createdAt: new Date(Date.now() - 9 * 60 * 60_000).toISOString() } });
      const key = `journal-native/${upload}/${filename}`;
      objects.set(key, { bytes, etag: `"${upload}"` });
      return { id: media.id, filename, key };
    };
    const review = async (id: string) => {
      const response = await invoke(id);
      assert.equal(response.status, 200, await response.clone().text());
      return response.json() as Promise<{ eligible: boolean; filename: string; blockers: string[]; plan: string }>;
    };
    const deletes = () => commands.filter(item => item instanceof DeleteObjectCommand).length;
    await t.test("runtime can check import provenance without reading the operator journal", async () => {
      const media = await make();
      await pg.query("insert into arnaud_cms.media_imports values(gen_random_uuid(),$1)", [media.id]);
      await pg.exec("set role arnaud_cms_runtime");
      try {
        await assert.rejects(pg.query("select * from arnaud_cms.media_imports"), /permission denied/);
        assert.deepEqual((await pg.query("select arnaud_cms.media_has_import($1) as used", [media.id])).rows, [{ used: true }]);
      } finally { await pg.exec("reset role"); }
      assert.equal((await review(media.id)).eligible, false);
    });
    await t.test("encoded file links count even without a native relationship", async () => {
      const media = await make();
      await pg.query("insert into arnaud_cms.posts(excerpt) values($1)", ["/api/cms/media/file/" + media.filename.replace("-", "%252D")]);
      assert.equal((await review(media.id)).eligible, false);
    });
    await t.test("disabled and unauthenticated inspection never touches storage; exact-origin and native membership gate deletion", async () => {
      const media = await make();
      process.env.ARNAUD_MEDIA_DELETION_ENABLED = "false";
      const before = commands.length;
      assert.equal((await review(media.id)).eligible, false);
      assert.equal(commands.length, before);
      assert.equal((await invoke(media.id, "delete-unused", { confirm: true })).status, 403);
      process.env.ARNAUD_MEDIA_DELETION_ENABLED = "true";
      assert.equal((await invoke(media.id, "deletion-review", undefined, {})).status, 403);
      for (const headers of [{ Authorization: `Bearer ${token}` }, { Authorization: `Bearer ${token}`, Origin: "https://hostile.example.test" }] as Record<string, string>[]) assert.equal((await invoke(media.id, "delete-unused", { confirm: true }, headers)).status, 403);
      process.env.CMS_ACCESS_MODE = "shared"; granted = false;
      assert.equal((await invoke(media.id)).status, 403);
      granted = true; process.env.CMS_ACCESS_MODE = "legacy";
      assert.equal(deletes(), 0);
      await assert.rejects(cms.delete({ collection: "media", id: media.id, user, overrideAccess: false }));
      assert.equal(Media.disableBulkDelete, true);
    });
    await t.test("main/private history and orphan versions remain protected, even when the latest draft no longer selects the file", async () => {
      const media = await make();
      let post = await cms.create({ collection: "posts", user, overrideAccess: false, draft: true, data: { title: "Synthetic saved use", body: body(media.id) } });
      assert.equal((await review(media.id)).eligible, false);
      post = await cms.update({ collection: "posts", id: post.id, user, overrideAccess: false, draft: true, data: { body: body(), editRevision: post.editRevision } });
      await pg.query("update arnaud_cms._posts_v set parent_id=null where parent_id=$1", [post.id]);
      const result = await review(media.id);
      assert.equal(result.eligible, false);
      assert.ok(result.blockers.some(reason => reason.includes("_posts_v")));
      assert.equal(deletes(), 0);
    });
    await t.test("active uploads, unknown derivatives, jobs and unguarded new relationships block deletion", async () => {
      const media = await make();
      activeUpload = true;
      assert.equal((await invoke(media.id)).status, 409);
      activeUpload = false;
      objects.set(media.key + ".untracked", { bytes, etag: '"extra"' });
      assert.equal((await invoke(media.id)).status, 409);
      objects.delete(media.key + ".untracked");
      await pg.exec("create table arnaud_cms.payload_jobs(id uuid primary key); insert into arnaud_cms.payload_jobs values(gen_random_uuid())");
      assert.equal((await review(media.id)).eligible, false);
      await pg.exec("drop table arnaud_cms.payload_jobs");
      await pg.exec("create table arnaud_cms.synthetic_new_use(id uuid primary key,media_id uuid references arnaud_cms.media(id))");
      assert.equal((await review(media.id)).eligible, false);
      await pg.exec("drop table arnaud_cms.synthetic_new_use");
      await pg.exec("alter table arnaud_cms.posts_rels disable trigger arnaud_delete_guard_media_id");
      try { assert.equal((await review(media.id)).eligible, false); }
      finally { await pg.exec("alter table arnaud_cms.posts_rels enable trigger arnaud_delete_guard_media_id"); }
      await pg.exec("alter table arnaud_cms._posts_v_rels rename to synthetic_missing_history");
      try { assert.equal((await review(media.id)).eligible, false); }
      finally { await pg.exec("alter table arnaud_cms.synthetic_missing_history rename to _posts_v_rels"); }
      process.env.ARNAUD_SITE_EXPANSION_ENABLED = "false";
      assert.equal((await invoke(media.id)).status, 409, "Disabled sections cannot silently become empty usage");
      process.env.ARNAUD_SITE_EXPANSION_ENABLED = "true";
      assert.equal(deletes(), 0);
    });
    await t.test("another user's native editor lease is not an unused-file grant", async () => {
      const media = await make();
      const otherUser = await cms.create({ collection: "cms-users", data: { email: "other-synthetic@example.test" } });
      await cms.db.create({ collection: "payload-locked-documents", data: { document: { relationTo: "media", value: media.id }, user: { relationTo: "cms-users", value: otherUser.id } } });
      const checked = await review(media.id);
      assert.equal(checked.eligible, false);
      assert.ok(checked.blockers.some(reason => reason.includes("editor")));
      assert.equal(deletes(), 0);
    });
    await t.test("fresh metadata, usage, filename and signed confirmation are mandatory", async () => {
      const media = await make();
      const checked = await review(media.id);
      assert.equal(checked.eligible, true);
      assert.equal((await invoke(media.id, "delete-unused", { confirm: false, filename: media.filename, plan: checked.plan })).status, 400);
      assert.equal((await invoke(media.id, "delete-unused", { confirm: true, filename: "wrong.png", plan: checked.plan })).status, 409);
      assert.equal((await invoke(media.id, "delete-unused", { confirm: true, filename: media.filename, plan: checked.plan + "bad" })).status, 409);
      // A copy in another account can have identical bytes, key and ETag.
      process.env.R2_ACCOUNT_ID = "b".repeat(32);
      try { assert.equal((await invoke(media.id, "delete-unused", { confirm: true, filename: media.filename, plan: checked.plan })).status, 409); }
      finally { process.env.R2_ACCOUNT_ID = "a".repeat(32); }
      await cms.update({ collection: "media", id: media.id, data: { alt: "Updated synthetic description" }, user, overrideAccess: false });
      assert.equal((await invoke(media.id, "delete-unused", { confirm: true, filename: media.filename, plan: checked.plan })).status, 409);
      const current = await review(media.id);
      await cms.create({ collection: "posts", user, overrideAccess: false, draft: true, data: { title: "New saved use", body: body(media.id) } });
      assert.equal((await invoke(media.id, "delete-unused", { confirm: true, filename: media.filename, plan: current.plan })).status, 409);
      assert.equal(deletes(), 0);
    });
    await t.test("reservation guards reject concurrent native saves, inactive settings selections and metadata changes", async () => {
      const media = await make(), repo = mediaDeletionRepository(cms, identity.id), adapter = deletionStorage();
      const checked = await inspectDeletion(repo, adapter, media.id); adapter.close?.();
      assert.ok(checked.manifest);
      await repo.reserve(checked.manifest, identity.id);
      await assert.rejects(pg.query("insert into arnaud_cms.posts(excerpt) values($1)", ["/api/cms/media/file/" + media.filename]), /reserved for deletion/);
      await assert.rejects(cms.create({ collection: "posts", user, overrideAccess: false, draft: true, data: { title: "Racing saved use", body: body(media.id) } }), reserved);
      await assert.rejects(cms.update({ collection: "media", id: media.id, user, overrideAccess: false, data: { alt: "Racing metadata" } }), reserved);
      await assert.rejects(cms.updateGlobal({ slug: "site-settings", user, overrideAccess: false, draft: true, data: { homepage: { photography: { source: "none", image: media.id } }, editRevision: 0 } }), reserved);
      assert.equal((await review(media.id)).eligible, false);
      assert.equal(objects.has(media.key), true);
      assert.equal(deletes(), 0);
    });
    await t.test("verified unused deletion removes exactly the original and metadata; durable tombstone prevents replay/reuse", async () => {
      const media = await make(), other = await make();
      await cms.db.create({ collection: "payload-locked-documents", data: { document: { relationTo: "media", value: media.id }, user: { relationTo: "cms-users", value: identity.id } } });
      const checked = await review(media.id);
      assert.equal(checked.eligible, true, checked.blockers.join(" "));
      const response = await invoke(media.id, "delete-unused", { confirm: true, filename: media.filename, plan: checked.plan });
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(objects.has(media.key), false);
      assert.equal(objects.has(other.key), true);
      assert.equal(await cms.db.findOne({ collection: "media", where: { id: { equals: media.id } } }), null);
      assert.equal((await pg.query<{ phase: string }>("select phase from arnaud_cms.media_deletion_intents where media_id=$1", [media.id])).rows[0].phase, "complete");
      assert.equal((await invoke(media.id, "delete-unused", { confirm: true, filename: media.filename, plan: checked.plan })).status, 409);
      await assert.rejects(cms.db.create({ collection: "media", customID: media.id, data: { filename: "reused.png" } }), reserved);
      await assert.rejects(cms.db.create({ collection: "media", data: { filename: "different-id.png", uploadIdentity: media.key.split("/")[1] } }), reserved);
      assert.equal(deletes(), 1);
    });
    await t.test("unknown storage completion keeps metadata and reservation; inspection cannot authorize blind retry", async () => {
      const media = await make(), checked = await review(media.id);
      loseDeleteResponse = true;
      assert.equal((await invoke(media.id, "delete-unused", { confirm: true, filename: media.filename, plan: checked.plan })).status, 409);
      loseDeleteResponse = false;
      assert.ok(await cms.db.findOne({ collection: "media", where: { id: { equals: media.id } } }));
      assert.equal((await review(media.id)).eligible, false);
      assert.equal((await pg.query<{ phase: string }>("select phase from arnaud_cms.media_deletion_intents where media_id=$1", [media.id])).rows[0].phase, "reserved");
      assert.equal((await invoke(media.id, "delete-unused", { confirm: true, filename: media.filename, plan: checked.plan })).status, 409);
      assert.equal(deletes(), 2);
    });
    assert.ok(storage.mock.callCount() > 0);
    await assert.rejects(deletionDown(), /forward-only/);
  } finally {
    globalThis.fetch = fetch;
    await payload?.destroy(); await payload?.db.pool.end();
    await server.stop(); await pg.close();
    process.env = env;
  }
});

test("native-only ownership, verification, age and unsupported derivative models fail closed", () => {
  const media: ManagedOriginal = { id: randomUUID(), filename: "synthetic.png", prefix: "journal-native", objectKey: randomUUID(), uploadIdentity: "", verified: true, sha256: "a".repeat(64), bytes: 32, mime: "image/png", createdAt: new Date(Date.now() - 9 * 3600_000).toISOString(), fingerprint: "synthetic" };
  media.uploadIdentity = media.objectKey;
  assert.deepEqual(originalBlockers(media), []);
  for (const changes of [{ verified: false }, { sha256: "forged" }, { createdAt: new Date().toISOString() }, { mime: "video/mp4", filename: "synthetic.mp4" }, { objectKey: `large-originals/${media.objectKey}` }, { prefix: "uploads" }, { filename: "../synthetic.png" }, { bytes: 1024 ** 3 }]) assert.ok(originalBlockers({ ...media, ...changes }).length);
});
