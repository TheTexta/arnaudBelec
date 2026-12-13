import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { Pool } from "pg";
import { newsletterConfigured } from "./config";
import { dispatchBatch } from "./dispatch";
import { hash } from "./provider";
import { queueFirstPublication } from "./queue";
import { NewsletterStore } from "./store";

const secret = "isolated-native-newsletter-test-secret-only";
const origin = "https://newsletter.example.test";

// Read the existing, static migration SQL without initializing its old adapter.
// Only this in-memory fixture receives DDL; no application schema is changed.
async function migrationSQL(name: string) {
  const source = await readFile(new URL(`../../migrations/${name}.ts`, import.meta.url), "utf8");
  const statements = [...source.matchAll(/db\.execute\(sql`([\s\S]*?)`\)/g)];
  assert.equal(statements.length, 1, "fixture expects one static SQL migration");
  assert.ok(!statements[0][1].includes("${"), "fixture must not ignore SQL parameters");
  return statements[0][1];
}

test("existing newsletter schema and caller-owned publication transaction under private runtime grants", { timeout: 120000 }, async t => {
  const oldEnv = { ...process.env }, oldFetch = globalThis.fetch;
  const pg = await PGlite.create();
  const server = new PGLiteSocketServer({ db: pg, port: 0, host: "127.0.0.1", maxConnections: 5 });
  let pool: Pool | undefined;
  try {
    globalThis.fetch = async () => assert.fail("Unexpected network: newsletter fixture is isolated");
    await pg.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    await pg.exec(await readFile(new URL("../../supabase/migrations/20261030231725_create_arnaud_blog.sql", import.meta.url), "utf8"));
    await pg.exec(await readFile(new URL("../../deploy/cms/roles.sql", import.meta.url), "utf8"));
    for (const name of [
      "20261031_200002_payload_journal", "20261031_202034_history_precision", "20261102_200000_native_journal",
      "20261104_110000_portfolio_categories", "20261104_120000_site_expansion", "20261212_120000_post_deletion_retention",
    ]) await pg.exec(`begin; set local role arnaud_cms_migrator; ${await migrationSQL(name)}; commit;`);
    await server.start();
    const connectionString = `postgresql://postgres:postgres@${server.getServerConn()}/postgres`;
    Object.assign(process.env, {
      NODE_ENV: "test", ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", ARNAUD_NEWSLETTER_ENABLED: "true",
      ARNAUD_CMS_DATABASE_URL: connectionString, ARNAUD_CMS_ORIGIN: origin,
      ARNAUD_NEWSLETTER_API_KEY: "re_synthetic_fixture_not_a_real_key", ARNAUD_NEWSLETTER_FROM: "journal@example.test", ARNAUD_NEWSLETTER_TOKEN_SECRET: secret,
    });
    const runtime = pool = new Pool({ connectionString, max: 1 });
    await runtime.query("set role arnaud_cms_runtime");
    assert.equal((await runtime.query("select current_user")).rows[0].current_user, "arnaud_cms_runtime");
    const query = (text: string, values?: unknown[]) => runtime.query(text, values);
    const store = new NewsletterStore(query), otherStore = new NewsletterStore(query);
    const count = async () => Number((await runtime.query("select count(*) n from arnaud_cms.newsletter_deliveries")).rows[0].n);
    const settings = randomUUID();
    let post: string;
    const draft = async () => {
      const id = randomUUID();
      await runtime.query("insert into arnaud_cms.posts (id,title,slug,_status) values ($1,$2,$3,'draft')", [id, "Synthetic newsletter post", `entry-${id}`]);
      return id;
    };
    // Models the required publication-caller contract; it does not replace
    // integration tests for the journal command that owns that transition.
    const publish = async (id: string) => {
      const db = await runtime.connect();
      try {
        await db.query("begin");
        const before = (await db.query("select first_published_at from arnaud_cms.posts where id=$1 for update", [id])).rows[0];
        await db.query("update arnaud_cms.posts set _status='published',first_published_at=coalesce(first_published_at,now()) where id=$1", [id]);
        if (!before.first_published_at) await queueFirstPublication(db, id);
        await db.query("commit");
      } catch (error) { await db.query("rollback"); throw error; }
      finally { db.release(); }
    };

    await t.test("only published enabled main settings are ready; drafts/history cannot enable or override them", async () => {
      assert.equal(await newsletterConfigured(query), false);
      await runtime.query("insert into arnaud_cms.site_settings (id,newsletter_enabled,_status) values ($1,true,'draft')", [settings]);
      await runtime.query("insert into arnaud_cms._site_settings_v (version_newsletter_enabled,version__status,latest) values (true,'published',true)");
      assert.equal(await newsletterConfigured(query), false);
      const existing = await draft(); await publish(existing);
      assert.equal(await count(), 0, "private settings must not enqueue announcements");
      await runtime.query("update arnaud_cms.site_settings set _status='published' where id=$1", [settings]);
      await runtime.query("update arnaud_cms._site_settings_v set version_newsletter_enabled=false,version__status='draft'");
      assert.equal(await newsletterConfigured(query), true);
      await publish(existing);
      assert.equal(await count(), 0, "enabling settings must not backfill an existing publication");
      await runtime.query("update arnaud_cms.site_settings set _status='draft' where id=$1", [settings]);
      assert.equal(await newsletterConfigured(query), false);
      await runtime.query("update arnaud_cms.site_settings set _status='published' where id=$1", [settings]);
    });
    await t.test("existing subscriber columns support private double opt-in and runtime-only access", async () => {
      for (const address of ["first@example.test", "second@example.test"]) {
        const value = await store.requestConfirmation(address, secret); assert.ok(value);
        assert.equal(await otherStore.requestConfirmation(address, secret), null);
        const row = (await runtime.query("select confirmation_hash from arnaud_cms.newsletter_subscribers where email=$1", [address])).rows[0];
        assert.equal(row.confirmation_hash, hash(value));
        assert.equal(await otherStore.confirm(value), true); assert.equal(await store.confirm(value), false);
      }
      for (const table of ["newsletter_subscribers", "newsletter_deliveries", "newsletter_recipients"]) {
        for (const role of ["anon", "authenticated"]) assert.equal((await pg.query<{ allowed: boolean }>("select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') allowed", [role, `arnaud_cms.${table}`])).rows[0].allowed, false);
      }
      await assert.rejects(runtime.query("create table arnaud_cms.forbidden_newsletter_ddl(id integer)"), /permission denied/);
    });
    await t.test("first publication queues once; draft/history edits and republish do not enqueue", async () => {
      post = await draft();
      assert.equal(await count(), 0);
      await publish(post);
      assert.equal(await count(), 1);
      await runtime.query("insert into arnaud_cms._posts_v (parent_id,version_title,version__status,latest,autosave) values ($1,'Private autosave','draft',true,true)", [post]);
      assert.equal(await count(), 1);
      assert.equal((await store.publishedPost(post))?.title, "Synthetic newsletter post");
      await runtime.query("update arnaud_cms.posts set _status='draft' where id=$1", [post]);
      assert.equal(await store.publishedPost(post), null);
      await publish(post);
      assert.equal(await count(), 1);
      const db = await runtime.connect();
      try {
        await db.query("begin");
        await queueFirstPublication(db, post);
        await db.query("commit");
      } finally { db.release(); }
      assert.equal(await count(), 1, "stable publication key prevents duplicate queue calls");
    });
    await t.test("publication and settings use the supplied transaction; rollback removes publication and outbox together", async () => {
      const id = await draft();
      await runtime.query("update arnaud_cms.site_settings set newsletter_enabled=false where id=$1", [settings]);
      const db = await runtime.connect();
      try {
        await db.query("begin");
        await db.query("update arnaud_cms.site_settings set newsletter_enabled=true where id=$1", [settings]);
        await db.query("update arnaud_cms.posts set _status='published',first_published_at=now() where id=$1", [id]);
        await queueFirstPublication(db, id);
        assert.equal((await db.query("select post_id from arnaud_cms.newsletter_deliveries where post_id=$1", [id])).rows.length, 1);
      } finally { await db.query("rollback"); db.release(); }
      assert.equal(await count(), 1);
      assert.equal(await newsletterConfigured(query), false);
      const after = (await runtime.query("select _status,first_published_at from arnaud_cms.posts where id=$1", [id])).rows[0];
      assert.equal(after._status, "draft"); assert.equal(after.first_published_at, null);
      await runtime.query("update arnaud_cms.site_settings set newsletter_enabled=true where id=$1", [settings]);
    });
    await t.test("two store instances claim distinct recipients and dispatch once through mocked Resend", async () => {
      const delivery = await store.nextDelivery(); assert.ok(delivery);
      await store.seed(delivery.id, 10);
      // The single-connection fixture serializes sessions: durable lease
      // exclusion is covered here, not real PostgreSQL parallel isolation.
      const claims = await Promise.all([store.claim(delivery.id), otherStore.claim(delivery.id)]);
      assert.ok(claims[0]); assert.ok(claims[1]); assert.notEqual(claims[0].id, claims[1].id);
      assert.equal(await otherStore.claim(delivery.id), null);
      let sends = 0;
      globalThis.fetch = async (url, options) => {
        assert.equal(String(url), "https://api.resend.com/emails"); assert.equal(options?.method, "POST");
        assert.match((options?.headers as Record<string, string>)["Idempotency-Key"], /^arnaud-newsletter:/);
        const message = JSON.parse(String(options?.body));
        assert.ok(message.headers["List-Unsubscribe"]);
        assert.doesNotMatch(message.text, /Private autosave/);
        sends++; return Response.json({ id: `mock-native-${sends}` });
      };
      const deps = { store, config: { origin, secret, from: "journal@example.test" }, readPost: (id: string) => store.publishedPost(id) };
      assert.equal((await dispatchBatch(deps)).processed, 0); assert.equal(sends, 0, "active claims must not send twice");
      for (const claim of claims) { assert.ok(claim); await store.finish(claim, "retry", "fixture_released_without_send"); }
      await runtime.query("update arnaud_cms.newsletter_recipients set retry_at=now()-interval '1 second'");
      assert.equal((await dispatchBatch(deps)).outcomes.sent, 2);
      assert.equal((await dispatchBatch(deps)).processed, 0); assert.equal(sends, 2);
      assert.equal((await runtime.query("select id from arnaud_cms.newsletter_recipients where status='sent' and provider_id is not null")).rows.length, 2);
    });
    await t.test("deleting a withdrawn post retains detached publication and provider receipts", async () => {
      await runtime.query("update arnaud_cms.posts set _status='draft' where id=$1", [post!]);
      await runtime.query("delete from arnaud_cms.posts where id=$1", [post!]);
      const delivery = (await runtime.query("select post_id,status,publication_key from arnaud_cms.newsletter_deliveries")).rows[0];
      assert.equal(delivery.post_id, null); assert.equal(delivery.status, "complete"); assert.equal(delivery.publication_key, `first:${post!}`);
      assert.equal((await runtime.query("select id from arnaud_cms.newsletter_recipients where status='sent' and provider_id is not null")).rows.length, 2);
    });
  } finally {
    try { await pool?.end(); }
    finally { await server.stop(); await pg.close(); process.env = oldEnv; globalThis.fetch = oldFetch; }
  }
});
