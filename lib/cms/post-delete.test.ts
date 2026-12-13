import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { buildConfig, createLocalReq, getPayload, handleEndpoints, type Payload } from "payload";
import { S3Client } from "@aws-sdk/client-s3";
import { Posts } from "./posts";
import { Media } from "./media";
import { Videos, FashionProjects } from "./projects";
import { SiteSettings } from "./site-settings";
import { supabaseStrategy } from "./auth";
import { NewsletterSubscribers, NewsletterDeliveries, NewsletterRecipients } from "../newsletter/collections";
import { dispatchBatch } from "../newsletter/dispatch";
import { NewsletterStore } from "../newsletter/store";
import { up as retentionUp, down as retentionDown } from "../../migrations/20261212_120000_post_deletion_retention";
import type { Post, NewsletterDelivery } from "../../payload-types";

const origin = "http://localhost:3105";
const body = (media: string): Post["body"] => ({ root: { type: "root", direction: null, format: "", indent: 0, version: 1, children: [
  { type: "paragraph", direction: null, format: "", indent: 0, version: 1, children: [{ type: "text", version: 1, text: "Synthetic post", format: 0, detail: 0, mode: "normal", style: "" }] },
  { type: "upload", version: 3, relationTo: "media", value: media, fields: {} },
] } });

test("confirmed native Journal deletion removes only an unpublished post and its private history", { timeout: 90000 }, async t => {
  const env = { ...process.env }, originalFetch = globalThis.fetch;
  const pg = await PGlite.create();
  const server = new PGLiteSocketServer({ db: pg, port: 0, host: "127.0.0.1", maxConnections: 5 });
  await server.start();
  Object.assign(process.env, {
    ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", ARNAUD_CMS_ORIGIN: origin,
    SUPABASE_URL: "https://auth.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-only",
    CMS_ACCESS_MODE: "legacy", DISABLE_PAYLOAD_HMR: "true",
  });
  let payload: Payload | undefined;
  const storage = t.mock.method(S3Client.prototype, "send", async () => { throw new Error("Post deletion must never read or delete storage."); });
  try {
    // Only this new in-memory database is schema-pushed. Native lock checks use
    // a second connection; PGlite cannot emulate those, so disable fixture locks,
    // NOT the endpoint's mandatory overrideLock:false. No real data/services.
    payload = await getPayload({ config: buildConfig({
      secret: "isolated-journal-delete-test-secret-only", telemetry: false, graphQL: { disable: true },
      typescript: { autoGenerate: false }, routes: { api: "/api/cms" },
      collections: [
        { slug: "cms-users", auth: { disableLocalStrategy: true, strategies: [supabaseStrategy] }, fields: [{ name: "email", type: "email" }] },
        { ...Posts, lockDocuments: false }, Media, Videos, FashionProjects,
        NewsletterSubscribers, NewsletterDeliveries, NewsletterRecipients,
      ],
      globals: [SiteSettings],
      editor: lexicalEditor(),
      db: postgresAdapter({ schemaName: "arnaud_cms", idType: "uuid", push: true, pool: { connectionString: `postgresql://postgres:postgres@${server.getServerConn()}/postgres`, max: 3 } }),
    }) });
    const cms = payload;
    (cms.db.pool as unknown as { _clients: { release: () => void }[] })._clients[0].release();
    const identity = await cms.create({ collection: "cms-users", data: { email: "synthetic@example.test" } });
    process.env.SUPABASE_ADMIN_USER_IDS = identity.id;
    const user = { ...identity, collection: "cms-users" as const, _strategy: "supabase" };
    let granted = true, authID = identity.id, membershipReads = 0;
    const token = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url")}.synthetic`;
    globalThis.fetch = async (input, init) => {
      const path = new URL(String(input)).pathname;
      assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${token}`);
      if (path === "/auth/v1/user") return Response.json({ id: authID, email: identity.email });
      assert.equal(path, "/rest/v1/rpc/cms_has_access", "Only synthetic native Auth/membership may perform HTTP");
      membershipReads++;
      return Response.json(granted);
    };
    const invoke = (path: string, method = "POST", data?: unknown, headers: Record<string, string> = { Authorization: `Bearer ${token}`, Origin: origin }) => handleEndpoints({
      config: cms.config, path: new URL(path, origin).pathname, request: new Request(`${origin}${path}`, {
        method, headers: { "Content-Type": "application/json", ...headers }, body: data === undefined ? undefined : JSON.stringify(data),
      }),
    });
    const image = await cms.db.create({ collection: "media", data: { filename: "retained.png", mimeType: "image/png", verified: true, sha256: "a".repeat(64), uploadIdentity: randomUUID(), alt: "Synthetic image" } });
    const originalMedia = await cms.db.findOne({ collection: "media", where: { id: { equals: image.id } } });
    const makePost = (title = "Synthetic private post") => cms.create({ collection: "posts", user, overrideAccess: false, draft: true, data: { title, body: body(image.id) } });
    let post = await makePost();
    const unrelated = await makePost("Retained unrelated draft");
    post = await cms.update({ collection: "posts", id: post.id, user, overrideAccess: false, draft: true, autosave: true, data: { title: "Latest saved private title", editRevision: post.editRevision } });
    const path = `/api/cms/posts/${post.id}/delete-post`;
    const command = () => ({ confirm: true, title: post.title, editRevision: post.editRevision });
    const versions = () => cms.findVersions({ collection: "posts", where: { parent: { equals: post.id } }, user, overrideAccess: false, pagination: false });
    const historyBefore = (await versions()).docs;
    assert.ok(historyBefore.length >= 2);

    await t.test("anonymous, revoked, cross-origin and missing-origin requests cannot delete", async () => {
      for (const headers of [{ Origin: origin }, { Authorization: `Bearer ${token}` }, { Authorization: `Bearer ${token}`, Origin: "https://hostile.example.test" }] as Record<string, string>[]) {
        assert.equal((await invoke(path, "POST", command(), headers)).status, 403);
      }
      const cookie = { Cookie: `arnaud-cms-access=${token}`, Origin: "https://hostile.example.test" };
      assert.equal((await invoke(path, "POST", command(), cookie)).status, 403);
      authID = randomUUID();
      assert.equal((await invoke(path, "POST", command())).status, 403);
      authID = identity.id;
      process.env.SUPABASE_ADMIN_USER_IDS = "";
      assert.equal((await invoke(path, "POST", command())).status, 403);
      process.env.SUPABASE_ADMIN_USER_IDS = identity.id;
      assert.deepEqual((await versions()).docs, historyBefore);
    });
    await t.test("raw single/bulk DELETE and forged Local API context never grant native permission", async () => {
      const req = await createLocalReq({ user }, cms);
      assert.equal(await Posts.access!.delete!({ req }), false, "Collection permissions must not expose generic deletion");
      assert.equal(await Posts.access!.delete!({ req, id: post.id }), false);
      assert.equal((await invoke(`/api/cms/posts/${post.id}`, "DELETE")).status, 403);
      assert.equal((await invoke("/api/cms/posts?where[id][equals]=" + post.id, "DELETE")).status, 403);
      await assert.rejects(cms.delete({ collection: "posts", id: post.id, user, overrideAccess: true, context: { arnaudPostDelete: command() } }), /confirmed Delete post/);
      await assert.rejects(cms.delete({ collection: "posts", where: { id: { equals: post.id } }, user, overrideAccess: true }), /confirmed Delete post/);
      assert.equal(Posts.disableBulkDelete, true);
      assert.equal((await invoke(`/api/cms/media/${image.id}`, "DELETE")).status, 403);
      for (const collection of ["videos", "fashion-projects"]) assert.equal((await invoke(`/api/cms/${collection}/${post.id}/delete-post`, "POST", command())).status, 404);
    });
    await t.test("confirmation and exact current title/revision are mandatory; query overrides cannot bypass checks", async () => {
      for (const invalid of [{}, { ...command(), confirm: false }, { ...command(), editRevision: String(post.editRevision) }, { ...command(), editRevision: -1 }, { ...command(), title: "" }]) {
        assert.equal((await invoke(path, "POST", invalid)).status, 400);
      }
      assert.equal((await invoke(path + "?overrideAccess=true&overrideLock=true", "POST", { ...command(), editRevision: post.editRevision - 1 })).status, 409);
      assert.equal((await invoke(path, "POST", { ...command(), title: "Old main-row title" })).status, 409);
      assert.deepEqual((await versions()).docs, historyBefore);
    });
    await t.test("deletion rolls back native version removal on a later failure", async rollback => {
      const fail = rollback.mock.method(cms.db, "deleteOne", async () => { throw new Error("Synthetic deletion fault"); });
      const response = await invoke(path, "POST", command());
      assert.equal(response.status, 503);
      fail.mock.restore();
      assert.deepEqual((await versions()).docs, historyBefore);
      assert.equal((await cms.findByID({ collection: "posts", id: post.id, draft: true, user, overrideAccess: false })).title, post.title);
    });
    await t.test("a racing completed autosave invalidates confirmation; current deletion removes every native version", async () => {
      const stale = command();
      post = await cms.update({ collection: "posts", id: post.id, user, overrideAccess: false, draft: true, autosave: true, data: { title: post.title, editRevision: post.editRevision } });
      assert.equal((await invoke(path, "POST", stale)).status, 409);
      const response = await invoke(path, "POST", command());
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(await response.json(), { id: post.id });
      assert.equal((await versions()).totalDocs, 0);
      await assert.rejects(cms.findByID({ collection: "posts", id: post.id, draft: true, user, overrideAccess: false }));
      assert.equal((await invoke(path, "POST", command())).status, 404);
      await assert.rejects(cms.update({ collection: "posts", id: post.id, draft: true, data: { editRevision: post.editRevision }, user, overrideAccess: false }), /no longer exists/);
      assert.equal((await cms.findByID({ collection: "posts", id: unrelated.id, user, overrideAccess: false, draft: true })).title, unrelated.title);
      assert.deepEqual(await cms.db.findOne({ collection: "media", where: { id: { equals: image.id } } }), originalMedia);
    });
    await t.test("live main documents cannot be deleted through a private draft; unpublish is a separate required action", async () => {
      let live = await cms.create({ collection: "posts", user, overrideAccess: false, data: { title: "Synthetic live post", slug: "synthetic-live-post", editRevision: 0, body: body(image.id), _status: "published" } });
      live = await cms.update({ collection: "posts", id: live.id, draft: true, autosave: true, data: { title: "Private working copy of live post", editRevision: live.editRevision }, user, overrideAccess: false });
      const livePath = `/api/cms/posts/${live.id}/delete-post`;
      const liveCommand = { confirm: true, title: live.title, editRevision: live.editRevision };
      assert.equal((await invoke(livePath, "POST", liveCommand)).status, 409);
      assert.equal((await cms.findByID({ collection: "posts", id: live.id, overrideAccess: false }))._status, "published");
      const subscriber = await cms.db.create({ collection: "newsletter-subscribers", data: { email: "retained@example.test", status: "confirmed", unsubscribeHash: randomUUID() } });
      const delivery = await cms.db.create({ collection: "newsletter-deliveries", data: { publicationKey: `first:${live.id}`, post: live.id, status: "queued" } });
      const recipient = await cms.db.create({ collection: "newsletter-recipients", data: { deliveryKey: `${delivery.id}:${subscriber.id}`, delivery: delivery.id, subscriber: subscriber.id, status: "sent", providerId: "retained-provider-receipt", messageHash: "retained-digest" } });
      await cms.update({ collection: "posts", id: live.id, unpublishAllLocales: true, data: { _status: "draft" }, user, overrideAccess: false });
      const result = await invoke(livePath, "POST", liveCommand);
      assert.equal(result.status, 200, await result.clone().text());
      const retained = await cms.db.findOne<NewsletterDelivery>({ collection: "newsletter-deliveries", where: { id: { equals: delivery.id } } });
      assert.equal(retained!.publicationKey, `first:${live.id}`);
      assert.equal(retained!.post, null);
      assert.deepEqual(await cms.db.findOne({ collection: "newsletter-recipients", where: { id: { equals: recipient.id } } }), recipient);
      const store = new NewsletterStore((query, values) => pg.query(query, values));
      assert.deepEqual(await dispatchBatch({ store, readPost: async () => assert.fail("A detached publication must not read a post"), send: async () => assert.fail("A deleted post cannot send mail"), config: { origin, secret: "synthetic", from: "synthetic@example.test" } }), { processed: 0, outcomes: { withdrawn: 1 } });
      assert.equal((await cms.db.findOne<NewsletterDelivery>({ collection: "newsletter-deliveries", where: { id: { equals: delivery.id } } }))!.status, "cancelled");
      assert.deepEqual(await cms.db.findOne({ collection: "newsletter-recipients", where: { id: { equals: recipient.id } } }), recipient);
      assert.deepEqual(await cms.db.findOne({ collection: "media", where: { id: { equals: image.id } } }), originalMedia);
    });
    await t.test("shared-mode native authentication rechecks membership and does not trust the legacy allowlist", async () => {
      const target = await makePost("Synthetic shared member post");
      const targetPath = `/api/cms/posts/${target.id}/delete-post`;
      const targetCommand = { confirm: true, title: target.title, editRevision: target.editRevision };
      process.env.CMS_ACCESS_MODE = "shared";
      granted = false;
      assert.equal((await invoke(targetPath, "POST", targetCommand)).status, 403);
      granted = true;
      assert.equal((await invoke(targetPath, "POST", targetCommand)).status, 200);
      assert.ok(membershipReads >= 2);
    });
    assert.equal(storage.mock.callCount(), 0);
  } finally {
    globalThis.fetch = originalFetch;
    await payload?.destroy();
    await payload?.db.pool.end();
    await server.stop();
    await pg.close();
    process.env = env;
  }
});

test("a parent deletion removes even unprocessed versions but retains newsletter records", async () => {
  const pg = await PGlite.create();
  try {
    await pg.exec(`create role arnaud_cms_owner; create schema arnaud_cms authorization arnaud_cms_owner; set role arnaud_cms_owner;
      create table arnaud_cms.posts(id uuid primary key);
      create table arnaud_cms._posts_v(id uuid primary key, parent_id uuid constraint "_posts_v_parent_id_posts_id_fk" references arnaud_cms.posts on delete set null);
      create table arnaud_cms.newsletter_deliveries(id uuid primary key,publication_key text not null,post_id uuid not null references arnaud_cms.posts on delete set null);
      insert into arnaud_cms.posts values ('12345678-1234-4234-8234-123456789abc');
      insert into arnaud_cms._posts_v select gen_random_uuid(),id from arnaud_cms.posts;
      insert into arnaud_cms.newsletter_deliveries values ('22345678-1234-4234-8234-123456789abc','first:12345678-1234-4234-8234-123456789abc','12345678-1234-4234-8234-123456789abc');`);
    const { PgDialect } = await import("drizzle-orm/pg-core");
    const dialect = new PgDialect();
    const db = { execute: (statement: Parameters<typeof dialect.sqlToQuery>[0]) => { const query = dialect.sqlToQuery(statement); return pg.exec(query.sql); } };
    await retentionUp({ db } as unknown as Parameters<typeof retentionUp>[0]);
    assert.equal((await pg.query("select id from arnaud_cms._posts_v")).rows.length, 1);
    await pg.exec("delete from arnaud_cms.posts");
    assert.equal((await pg.query("select id from arnaud_cms._posts_v")).rows.length, 0);
    assert.deepEqual((await pg.query("select publication_key,post_id from arnaud_cms.newsletter_deliveries")).rows, [{ publication_key: "first:12345678-1234-4234-8234-123456789abc", post_id: null }]);
    await assert.rejects(retentionDown(), /forward-only/);
    await pg.exec("reset role");
    await assert.rejects(retentionUp({ db } as unknown as Parameters<typeof retentionUp>[0]), /Arnaud-only/);
  } finally { await pg.close(); }
});
