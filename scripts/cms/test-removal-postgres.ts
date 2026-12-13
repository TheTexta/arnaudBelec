// No application credentials, external targets or persistent volumes. Use only
// a fresh local PG15 container with the checked-in roles and native migrations.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { buildConfig, createLocalReq, getPayload, type Payload } from "payload";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { postgresAdapter } from "@payloadcms/db-postgres";
import pg from "pg";
import { mediaDeletionRepository } from "../../lib/cms/media-deletion-repository";
import { supabaseStrategy } from "../../lib/cms/auth";
import { Media, journalStorage } from "../../lib/cms/media";
import { deletePostEndpoint } from "../../lib/cms/post-delete";
import { Posts } from "../../lib/cms/posts";
import { migrations } from "../../migrations/index";

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
assert.match(docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}"), /^unix:\/\//);
assert.ok(!process.env.DOCKER_HOST || process.env.DOCKER_HOST.startsWith("unix://"));
const password = randomBytes(24).toString("hex");
const container = execFileSync("docker", ["run", "--rm", "--detach", "--pull=never", "--tmpfs",
  "/var/lib/postgresql/data", "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD", "postgres:15-alpine"],
{ encoding: "utf8", env: { ...process.env, POSTGRES_PASSWORD: password } }).trim();
const clients: pg.Client[] = [];
try {
  const port = Number(docker("port", container, "5432/tcp").match(/^127\.0\.0\.1:(\d+)$/)?.[1]);
  assert.ok(port);
  for (let i = 0; ; i++) {
    try { docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"); break; }
    catch (error) { if (i >= 60) throw error; await delay(250); }
  }
  async function connect(role: string) {
    const client = new pg.Client({ host: "127.0.0.1", port, user: "postgres", database: "postgres", password,
      connectionTimeoutMillis: 4000, statement_timeout: 10000 });
    await client.connect();
    clients.push(client);
    await client.query(`set role ${role}`);
    return client;
  }
  const admin = await connect("postgres");
  await admin.query("create role anon; create role authenticated; create role service_role bypassrls");
  for (const path of ["supabase/migrations/20261030231725_create_arnaud_blog.sql", "deploy/cms/roles.sql"]) {
    await admin.query(await readFile(new URL(`../../${path}`, import.meta.url), "utf8"));
  }
  const owner = await connect("arnaud_cms_owner");
  const actor = randomUUID(), post = randomUUID();
  for (const migration of migrations) {
    if (migration.name.endsWith("_post_deletion_retention")) {
      await owner.query("insert into arnaud_cms.posts(id,slug) values ($1,'synthetic')", [post]);
      await owner.query("insert into arnaud_cms.newsletter_deliveries(post_id,publication_key) values($1,'retained')", [post]);
    }
    await drizzle(owner).transaction(db => migration.up({ db } as unknown as Parameters<typeof migration.up>[0]));
  }
  const writer = await connect("arnaud_cms_runtime"), remover = await connect("arnaud_cms_runtime");
  await assert.rejects(writer.query("select * from arnaud_cms.media_imports"), /permission denied/);
  await assert.rejects(writer.query("delete from arnaud_cms.media_deletion_intents"), /permission denied/);
  await writer.query("delete from arnaud_cms.posts where id=$1", [post]);
  assert.deepEqual((await writer.query("select post_id,publication_key from arnaud_cms.newsletter_deliveries")).rows,
    [{ post_id: null, publication_key: "retained" }]);
  const repository = (db: unknown) => mediaDeletionRepository({ db: { drizzle: db } } as unknown as Payload, actor);
  const repo = repository(drizzle(remover));
  const blocker = async (client: pg.Client) => {
    for (let i = 0; i < 100; i++) {
      const { rows } = await admin.query("select cardinality(pg_blocking_pids($1)) as waiting", [(client as pg.Client & { processID: number }).processID]);
      if (rows[0].waiting) return;
      await delay(20);
    }
    assert.fail("Expected competing operation to be blocked");
  };
  for (const links of [false, true]) for (const writerFirst of [false, true]) {
    const id = randomUUID(), filename = `sample ${id}.png`;
    await writer.query("insert into arnaud_cms.media(id,filename,upload_identity) values ($1,$2,$3)", [id, filename, randomUUID()]);
    const { media, blockers } = await repo.inspect(id);
    assert.deepEqual(blockers, []);
    const manifest = { media, object: { scope: "local", key: filename, bytes: 1, etag: "local", sha256: "local" } };
    const save = () => links
      ? writer.query("insert into arnaud_cms.posts(excerpt) values($1)", ["/api/cms/media/file/" + encodeURIComponent(filename)])
      : writer.query("insert into arnaud_cms.site_settings(homepage_photography_image_id) values($1)", [id]);
    if (writerFirst) {
      await writer.query("begin");
      await save();
      const rejected = assert.rejects(repo.reserve(manifest, actor), /saved use|saved relationship/);
      await blocker(remover);
      await writer.query("commit");
      await rejected;
    } else {
      // Use the repository in a nested Drizzle transaction to hold the outer
      // transaction open at the precise point where the intent is durable on commit.
      let rejected: Promise<void> | undefined;
      await drizzle(remover).transaction(async tx => {
        await repository(tx).reserve(manifest, actor);
        rejected = assert.rejects(save(), /reserved for deletion/);
        await blocker(writer);
      });
      await rejected;
    }
  }
  // PGlite cannot exercise Payload's second-connection document lock read.
  const origin = "http://localhost:3105";
  Object.assign(process.env, { CMS_ACCESS_MODE: "legacy", ARNAUD_CMS_ORIGIN: origin,
    ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "false", DISABLE_PAYLOAD_HMR: "true" });
  await admin.query(`alter role arnaud_cms_runtime password '${password}'`);
  const cms = await getPayload({ config: buildConfig({
    secret: randomBytes(32).toString("hex"), telemetry: false, graphQL: { disable: true },
    typescript: { autoGenerate: false }, editor: lexicalEditor(), plugins: journalStorage(false),
    collections: [{ slug: "cms-users", auth: { disableLocalStrategy: true, strategies: [supabaseStrategy] },
      fields: [{ name: "email", type: "email" }] }, Posts, Media],
    db: postgresAdapter({ schemaName: "arnaud_cms", idType: "uuid", push: false, pool: {
      connectionString: `postgresql://arnaud_cms_runtime:${password}@127.0.0.1:${port}/postgres`, max: 3,
    } }),
  }) });
  try {
    (cms.db.pool as unknown as { _clients: { release: () => void }[] })._clients[0].release();
    const editor = await cms.create({ collection: "cms-users", data: { email: "editor@example.test" } });
    const other = await cms.create({ collection: "cms-users", data: { email: "other@example.test" } });
    process.env.SUPABASE_ADMIN_USER_IDS = editor.id;
    const user = { ...editor, collection: "cms-users" as const, _strategy: "supabase" };
    const target = await cms.create({ collection: "posts", draft: true, overrideAccess: false, user, data: { title: "Lock test" } });
    const drop = async () => {
      const req = await createLocalReq({ user }, cms);
      req.routeParams = { id: target.id };
      req.headers = new Headers({ Origin: origin });
      req.text = async () => JSON.stringify({ confirm: true, title: target.title, editRevision: target.editRevision });
      return deletePostEndpoint(req);
    };
    const lock = await cms.db.create({ collection: "payload-locked-documents", data: {
      document: { relationTo: "posts", value: target.id }, user: { relationTo: "cms-users", value: other.id },
    } });
    assert.equal((await drop()).status, 423);
    await cms.db.deleteOne({ collection: "payload-locked-documents", where: { id: { equals: lock.id } } });
    await writer.query("begin");
    await writer.query("update arnaud_cms.posts set edit_revision=edit_revision+1 where id=$1", [target.id]);
    const racing = drop();
    await admin.query(`do $$ begin for n in 1..100 loop
      if exists(select from pg_stat_activity where usename='arnaud_cms_runtime' and cardinality(pg_blocking_pids(pid))>0) then return; end if;
      perform pg_sleep(0.02);
    end loop; raise exception 'Expected stale deletion to wait for writer'; end $$`);
    await writer.query("commit");
    assert.equal((await racing).status, 409);
    target.editRevision++;
    assert.equal((await drop()).status, 200);
    assert.equal((await writer.query("select from arnaud_cms._posts_v where parent_id=$1", [target.id])).rowCount, 0);
  } finally {
    await cms.destroy();
    await cms.db.pool.end();
  }
  console.log("PG15 native migrations, Journal locks/revisions, newsletter retention, runtime grants and four Media races passed.");
} finally {
  await Promise.allSettled(clients.map(client => client.end()));
  docker("stop", "-t", "2", container);
}
