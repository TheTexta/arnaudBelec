import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Pool, PoolClient } from "pg";
import { createDocumentStore } from "./store-core";

type Doc = Record<string, unknown>;
class CmsError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
const rejectStatus = (status: number) => (error: unknown) => error instanceof CmsError && error.status === status;
const migrations = [
  "20261031_200002_payload_journal", "20261031_202034_history_precision",
  "20261102_200000_native_journal", "20261104_110000_portfolio_categories",
  "20261104_120000_site_expansion", "20261105_120000_homepage",
  "20261109_120000_page_customization", "20261212_120000_post_deletion_retention",
];
const body = (text: string, ids: string[] = []) => ({ root: { type: "root", children: [
  { type: "paragraph", children: [{ type: "text", text }] },
  ...ids.map(value => ({ type: "upload", relationTo: "media", value })),
] } });

async function fixture() {
  const pg = await PGlite.create();
  await pg.exec(`CREATE SCHEMA arnaud_cms; CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE ROLE arnaud_cms_owner SUPERUSER; SET ROLE arnaud_cms_owner;
    CREATE TABLE public.arnaud_blog_posts (id uuid);
    CREATE TABLE public.arnaud_blog_revisions (id uuid);
    CREATE TABLE public.arnaud_blog_media (id uuid);
    CREATE TABLE public.arnaud_blog_publications (id uuid);`);
  // Execute the checked-in SQL, without loading Payload or environment files.
  for (const migration of migrations) {
    const source = await readFile(new URL(`../../migrations/${migration}.ts`, import.meta.url), "utf8");
    const sql = source.match(/db\.execute\(\s*(?:sql|String\.raw)?\s*`([\s\S]*?)`/);
    assert.ok(sql, migration);
    await pg.exec(sql[1]);
  }
  const statements: string[] = [];
  let tail = Promise.resolve();
  const pool = {
    async connect() {
      const previous = tail;
      let release!: () => void;
      tail = new Promise<void>(resolve => { release = resolve; });
      await previous;
      return {
        async query(text: string, values?: unknown[]) {
          statements.push(text);
          return pg.query(text, values);
        },
        release,
      } as unknown as PoolClient;
    },
  } as unknown as Pool;
  const validationCalls: { kind: string; data: Doc; publishing: boolean }[] = [];
  let failValidation = false;
  let failQueue = false;
  const store = createDocumentStore({
    getPool: () => pool, CmsError,
    async validateDocument(db, kind, data, publishing) {
      assert.ok(db);
      validationCalls.push({ kind, data, publishing });
      if (failValidation) throw new CmsError("Synthetic invalid content.", 400);
      const references: string[] = [];
      function scan(value: unknown) {
        if (!value || typeof value !== "object") return;
        if (!Array.isArray(value) && (value as Doc).type === "upload") references.push(String((value as Doc).value));
        for (const item of Object.values(value)) scan(item);
      }
      scan(data.body);
      if (kind === "videos" || kind === "fashion-projects") {
        for (const field of ["cover", "film", "gallery", "turntableFrames"]) {
          const value = data[field];
          for (const id of Array.isArray(value) ? value : [value]) if (id) references.push(String(id));
        }
      }
      if (kind === "site-settings") {
        if (data.ambientAudio) references.push(String(data.ambientAudio));
        const home = data.homepage as Record<string, Doc> | undefined;
        for (const selection of Object.values(home ?? {})) if (selection?.source === "media" && selection.image) references.push(String(selection.image));
      }
      return { ...data, mediaReferences: [...new Set(references)] };
    },
    async queueFirstPublication(db, id) {
      if (failQueue) throw new Error("Synthetic queue failure");
      await db.query("INSERT INTO arnaud_cms.newsletter_deliveries (publication_key, post_id) VALUES ($1, $2::uuid)", [`first:${id}`, id]);
    },
  });
  const media = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of media) await pg.query("INSERT INTO arnaud_cms.media (id, alt, verified, sha256) VALUES ($1, 'Synthetic image', true, 'synthetic-checksum')", [id]);
  return { pg, store, media, statements, validationCalls, failValidation: () => { failValidation = true; }, failQueue: () => { failQueue = true; } };
}

test("parameterized post lifecycle keeps live snapshots, full normalized history, immutable URLs and newsletter receipts", async t => {
  const f = await fixture();
  t.after(() => f.pg.close());
  const { store, media, pg } = f;
  const created = (await store.writeDocument("posts", { action: "save", revision: 0, data: {
    title: "Original ' ; DROP TABLE posts; --", slug: "original", excerpt: "Summary", body: body("Writing", [media[0]]),
    palette: { mode: "custom", background: "#ffffff", colourA: "#112233", colourB: "#334455", accent: "#667788" },
    editRevision: 999, _status: "published", firstPublishedAt: "2000-01-01", mediaReferences: [media[2]], isLive: true,
  } }))!;
  const id = String(created.id);
  assert.equal(created.editRevision, 1);
  assert.equal(created._status, "draft");
  assert.equal(created.isLive, false);
  assert.equal(created.firstPublishedAt, null);
  assert.deepEqual(created.mediaReferences, [media[0]]);
  assert.deepEqual(await store.readDocuments("posts", "live"), []);
  const published = (await store.writeDocument("posts", { action: "publish", id, revision: 1, data: {} }))!;
  assert.equal(published.isLive, true);
  assert.equal(published.editRevision, 2);
  assert.ok(published.firstPublishedAt);
  const originalPublication = published.firstPublishedAt;
  const draft = (await store.writeDocument("posts", { action: "autosave", id, revision: 2, data: {
    title: "Private title", body: body("Private writing", [media[1]]), palette: { accent: "#000000" },
  } }))!;
  assert.equal(draft.editRevision, 3);
  assert.equal(draft.isLive, true);
  assert.equal(draft._status, "draft");
  assert.equal(draft.autosave, true);
  assert.deepEqual(draft.palette, { mode: "custom", background: "#ffffff", colourA: "#112233", colourB: "#334455", accent: "#000000" });
  const [live] = await store.readDocuments("posts", "live", id);
  assert.equal(live.title, created.title);
  assert.equal(live.editRevision, 3);
  assert.deepEqual(live.mediaReferences, [media[0]]);
  const [edit] = await store.readDocuments("posts", "edit", id);
  assert.equal(edit.title, "Private title");
  assert.deepEqual(edit.mediaReferences, [media[1]]);
  assert.deepEqual(edit.body, body("Private writing", [media[1]]));
  assert.equal(edit.isLive, true);
  assert.equal(edit.editRevision, 3);
  assert.equal((await pg.query<{ title: string }>("SELECT title, _status FROM arnaud_cms.posts WHERE id = $1", [id])).rows[0].title, created.title);
  const history = await store.readHistory("posts", id);
  assert.equal(history.length, 3);
  assert.deepEqual(history.map(item => item.editRevision), [3, 2, 1]);
  assert.ok(history.every(item => typeof item.versionId === "string" && item.versionDate && item.isLive === true));
  assert.deepEqual(history.at(-1)!.mediaReferences, [media[0]]);
  assert.ok(f.statements.some(sql => sql.startsWith("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY")));
  assert.ok(f.statements.some(sql => sql.includes("FOR UPDATE")));
  assert.ok(f.statements.every(sql => !sql.includes("DROP TABLE posts")));
  await assert.rejects(store.writeDocument("posts", { action: "save", id, revision: 2, data: { title: "Stale" } }), rejectStatus(409));
  await assert.rejects(store.writeDocument("posts", { action: "save", id, revision: 3, data: { slug: "changed" } }), rejectStatus(409));
  const restored = (await store.writeDocument("posts", { action: "restore", id, revision: 3, versionId: String(created.versionId) }))!;
  assert.equal(restored._status, "draft");
  assert.equal(restored.isLive, true);
  assert.equal(restored.editRevision, 4);
  assert.equal(restored.firstPublishedAt, originalPublication);
  assert.equal((await store.readDocuments("posts", "live", id))[0].title, created.title);
  const latestPrivate = (await store.writeDocument("posts", { action: "save", id, revision: 4, data: { title: "Latest private" } }))!;
  await assert.rejects(store.writeDocument("posts", { action: "unpublish", id, revision: 4 }), rejectStatus(409));
  const unpublished = (await store.writeDocument("posts", { action: "unpublish", id, revision: 5 }))!;
  assert.equal(unpublished.title, latestPrivate.title);
  assert.equal(unpublished.isLive, false);
  assert.equal(unpublished.editRevision, 6);
  assert.deepEqual(await store.readDocuments("posts", "live", id), []);
  await store.writeDocument("posts", { action: "publish", id, revision: 6 });
  assert.equal((await store.readDocuments("posts", "live", id))[0].firstPublishedAt, originalPublication);
  assert.equal((await pg.query("SELECT * FROM arnaud_cms.newsletter_deliveries")).rows.length, 1);
  await assert.rejects(store.writeDocument("posts", { action: "delete", id, revision: 7, confirmationTitle: "Latest private" }), rejectStatus(409));
  const delivery = (await pg.query<{ id: string }>("SELECT id FROM arnaud_cms.newsletter_deliveries")).rows[0];
  const subscriber = randomUUID();
  await pg.query("INSERT INTO arnaud_cms.newsletter_subscribers (id, email, status, unsubscribe_hash) VALUES ($1, 'subscriber@example.test', 'confirmed', 'synthetic-unsubscribe')", [subscriber]);
  await pg.query("INSERT INTO arnaud_cms.newsletter_recipients (delivery_key, delivery_id, subscriber_id, status, provider_id) VALUES ('synthetic-receipt', $1, $2, 'sent', 'synthetic-provider-receipt')", [delivery.id, subscriber]);
  await store.writeDocument("posts", { action: "unpublish", id, revision: 7 });
  await assert.rejects(store.writeDocument("posts", { action: "delete", id, revision: 8, confirmationTitle: " Latest private " }), rejectStatus(409));
  await assert.rejects(store.writeDocument("posts", { action: "delete", id, revision: 7, confirmationTitle: "Latest private" }), rejectStatus(409));
  assert.equal(await store.writeDocument("posts", { action: "delete", id, revision: 8, confirmationTitle: "Latest private" }), null);
  assert.deepEqual(await store.readHistory("posts", id), []);
  assert.equal((await pg.query("SELECT * FROM arnaud_cms._posts_v")).rows.length, 0);
  assert.equal((await pg.query("SELECT * FROM arnaud_cms._posts_v_rels")).rows.length, 0);
  assert.equal((await pg.query("SELECT * FROM arnaud_cms.media")).rows.length, 3);
  assert.equal((await pg.query<{ post_id: string | null }>("SELECT post_id FROM arnaud_cms.newsletter_deliveries")).rows[0].post_id, null);
  assert.equal((await pg.query<{ provider_id: string }>("SELECT provider_id FROM arnaud_cms.newsletter_recipients")).rows[0].provider_id, "synthetic-provider-receipt");
  assert.equal((await pg.query("SELECT * FROM arnaud_cms.newsletter_subscribers")).rows.length, 1);
});

test("both project kinds retain ordered, repeated relationships and all scalar version fields", async t => {
  const f = await fixture();
  t.after(() => f.pg.close());
  for (const kind of ["videos", "fashion-projects"] as const) {
    const created = (await f.store.writeDocument(kind, { action: "publish", revision: 0, data: {
      title: kind, slug: kind, excerpt: "Original summary", body: body("Project"), cover: f.media[0], film: f.media[2],
      gallery: [f.media[1], f.media[0], f.media[1]], turntableFrames: [f.media[2], f.media[1]],
      credits: "Credits", year: "2026", videoSource: "youtube", youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      palette: { mode: "custom", background: "#ffffff", colourA: "#aaaaaa", colourB: "#bbbbbb", accent: "#cccccc" },
    } }))!;
    const id = String(created.id);
    assert.equal(created.cover, f.media[0]);
    assert.deepEqual(created.gallery, [f.media[1], f.media[0], f.media[1]]);
    await f.store.writeDocument(kind, { action: "save", id, revision: 1, data: { title: "Private", gallery: [f.media[2]], credits: "Private credits" } });
    const [live] = await f.store.readDocuments(kind, "live", id);
    const [draft] = await f.store.readDocuments(kind, "edit", id);
    assert.equal(live.title, kind);
    assert.deepEqual(live.gallery, created.gallery);
    assert.equal(draft.title, "Private");
    assert.deepEqual(draft.gallery, [f.media[2]]);
    assert.deepEqual(draft.turntableFrames, created.turntableFrames);
    assert.equal(draft.credits, "Private credits");
    const history = await f.store.readHistory(kind, id);
    assert.deepEqual(history[1].gallery, created.gallery);
    assert.equal(history[1].film, f.media[2]);
    assert.equal(history[1].year, "2026");
    assert.equal(history[1].excerpt, "Original summary");
    if (kind === "videos") {
      assert.equal(history[1].videoSource, "youtube");
      assert.equal(history[1].youtubeUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    } else assert.deepEqual(history[1].palette, created.palette);
    const other = (await f.store.writeDocument(kind, { action: "save", revision: 0, data: { title: "Other", slug: `${kind}-other` } }))!;
    await assert.rejects(f.store.writeDocument(kind, { action: "restore", id, revision: 2, versionId: String(other.versionId) }), rejectStatus(404));
    const restored = (await f.store.writeDocument(kind, { action: "restore", id, revision: 2, versionId: String(created.versionId) }))!;
    assert.deepEqual(restored.gallery, created.gallery);
    assert.equal(restored._status, "draft");
    assert.equal(restored.isLive, true);
    await assert.rejects(f.store.writeDocument(kind, { action: "delete", id, revision: 3, confirmationTitle: kind }), rejectStatus(400));
  }
});

test("settings have a logical singleton ID, private first-save, complete ordered arrays and reversible history", async t => {
  const f = await fixture();
  t.after(() => f.pg.close());
  const video = (await f.store.writeDocument("videos", { action: "publish", revision: 0, data: { title: "Film", slug: "film" } }))!;
  const first = (await f.store.writeDocument("site-settings", { action: "autosave", revision: 0, data: {
    intro: "Private intro", contactEmail: "synthetic@example.test", featuredPhotoId: randomUUID(), ambientAudio: f.media[2], newsletterEnabled: true,
    socialLinks: [{ id: "link-b", label: "Second", url: "https://second.example.test" }, { id: "link-a", label: "First", url: "https://first.example.test" }],
    colourPhotoIds: [{ id: "colour-b", photographId: randomUUID() }, { id: "colour-a", photographId: randomUUID() }],
    monochromePhotoIds: [{ photographId: randomUUID() }],
    homepage: { photography: { source: "media", image: f.media[0] }, palette: { fluidA: "#123456" } },
    videoPage: { heading: "Moving images", intro: "Films", featuredVideo: video.id, orderedVideos: [{ id: "film-row", video: video.id }] },
  } }))!;
  assert.equal(first.id, "site-settings");
  assert.equal(first.editRevision, 1);
  assert.equal((await f.pg.query("SELECT * FROM arnaud_cms.site_settings")).rows.length, 0);
  assert.deepEqual(await f.store.readDocuments("site-settings", "live"), []);
  const [edit] = await f.store.readDocuments("site-settings", "edit", "site-settings");
  for (const field of ["socialLinks", "colourPhotoIds", "monochromePhotoIds", "homepage", "videoPage"]) assert.deepEqual(edit[field], first[field]);
  assert.equal((edit.homepage as { palette: Doc }).palette.fluidB, "#ffe52f");
  const published = (await f.store.writeDocument("site-settings", { action: "publish", id: "site-settings", revision: 1 }))!;
  assert.equal(published.id, "site-settings");
  assert.equal(published.isLive, true);
  await f.store.writeDocument("site-settings", { action: "save", revision: 2, data: {
    intro: "New private intro", socialLinks: [], colourPhotoIds: [],
    homepage: { photography: { source: "none" }, palette: { background: "#000000" } },
    videoPage: { heading: "Private heading", orderedVideos: [] },
  } });
  const [live] = await f.store.readDocuments("site-settings", "live");
  assert.equal(live.intro, "Private intro");
  assert.deepEqual(live.socialLinks, first.socialLinks);
  assert.deepEqual(live.videoPage, first.videoPage);
  const history = await f.store.readHistory("site-settings", "site-settings");
  assert.equal(history.length, 3);
  assert.deepEqual(history[2].socialLinks, first.socialLinks);
  assert.deepEqual(history[2].monochromePhotoIds, first.monochromePhotoIds);
  assert.equal((history[0].homepage as { photography: Doc }).photography.image, f.media[0], "inactive selections remain recoverable");
  const restored = (await f.store.writeDocument("site-settings", { action: "restore", revision: 3, versionId: String(first.versionId) }))!;
  assert.deepEqual(restored.socialLinks, first.socialLinks);
  assert.deepEqual(restored.videoPage, first.videoPage);
  assert.equal(restored._status, "draft");
  assert.equal(restored.isLive, true);
  assert.equal((await f.store.readDocuments("site-settings", "live"))[0].editRevision, 4);
  await f.store.writeDocument("site-settings", { action: "unpublish", revision: 4 });
  assert.deepEqual(await f.store.readDocuments("site-settings", "live"), []);
  assert.deepEqual((await f.store.readDocuments("site-settings", "edit"))[0].socialLinks, first.socialLinks);
  assert.equal((await f.pg.query("SELECT * FROM arnaud_cms.site_settings_social_links")).rows.length, 2);
  assert.equal((await f.pg.query("SELECT * FROM arnaud_cms._site_settings_v_version_social_links")).rows.length, 8);
});

test("malformed/stale commands, active native locks, failed validation and queue errors fail closed without partial writes", async t => {
  const f = await fixture();
  t.after(() => f.pg.close());
  await assert.rejects(f.store.readDocuments("posts; DROP SCHEMA arnaud_cms" as never, "edit"), rejectStatus(400));
  await assert.rejects(f.store.readDocuments("posts", "edit", "' OR true --"), rejectStatus(400));
  await assert.rejects(f.store.writeDocument("posts", { action: "save", revision: "0" as never }), rejectStatus(400));
  await assert.rejects(f.store.writeDocument("posts", { action: "save", revision: 0, data: [] as never }), rejectStatus(400));
  await assert.rejects(f.store.writeDocument("posts", { action: "save", revision: 0, data: { palette: "invalid" } }), rejectStatus(400));
  const created = (await f.store.writeDocument("posts", { action: "save", revision: 0, data: { title: "Saved", slug: "saved", body: body("Saved") } }))!;
  const id = String(created.id);
  await assert.rejects(f.store.writeDocument("posts", { action: "unpublish", id, revision: 1, data: { title: "Replacement" } }), rejectStatus(400));
  const lockId = randomUUID();
  await f.pg.query("INSERT INTO arnaud_cms.payload_locked_documents (id) VALUES ($1)", [lockId]);
  await f.pg.query("INSERT INTO arnaud_cms.payload_locked_documents_rels (parent_id, path, posts_id) VALUES ($1, 'document', $2)", [lockId, id]);
  await assert.rejects(f.store.writeDocument("posts", { action: "save", id, revision: 1, data: { title: "Blocked" } }), rejectStatus(409));
  await assert.rejects(f.store.writeDocument("posts", { action: "delete", id, revision: 1, confirmationTitle: "Saved" }), rejectStatus(409));
  await f.pg.query("UPDATE arnaud_cms.payload_locked_documents SET updated_at = now() - interval '301 seconds' WHERE id = $1", [lockId]);
  const results = await Promise.allSettled([
    f.store.writeDocument("posts", { action: "save", id, revision: 1, data: { title: "First concurrent" } }),
    f.store.writeDocument("posts", { action: "save", id, revision: 1, data: { title: "Second concurrent" } }),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected" && rejectStatus(409)(result.reason)).length, 1);
  const settingsLock = randomUUID();
  await f.pg.query("INSERT INTO arnaud_cms.payload_locked_documents (id, global_slug) VALUES ($1, 'site-settings')", [settingsLock]);
  await assert.rejects(f.store.writeDocument("site-settings", { action: "save", revision: 0 }), rejectStatus(409));
  f.failQueue();
  await assert.rejects(f.store.writeDocument("posts", { action: "publish", id, revision: 2 }), rejectStatus(503));
  assert.equal((await f.store.readDocuments("posts", "edit", id))[0].editRevision, 2);
  assert.deepEqual(await f.store.readDocuments("posts", "live", id), []);
  assert.equal((await f.store.readHistory("posts", id)).length, 2);
  assert.equal((await f.pg.query("SELECT * FROM arnaud_cms.newsletter_deliveries")).rows.length, 0);
  f.failValidation();
  await assert.rejects(f.store.writeDocument("posts", { action: "save", id, revision: 2, data: { title: "Invalid" } }), rejectStatus(400));
  assert.equal((await f.store.readDocuments("posts", "edit", id))[0].title, "First concurrent");
  assert.equal((await f.store.readHistory("posts", id)).length, 2);
  assert.ok(f.validationCalls.every(call => call.data.editRevision === undefined && call.data._status === undefined && call.data.mediaReferences === undefined));
});

test("pre-existing migration-shaped rows hydrate without Payload and private writes retain originals and schema", async t => {
  const f = await fixture();
  t.after(() => f.pg.close());
  const schemaQuery = "SELECT table_name, column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = 'arnaud_cms' ORDER BY table_name, ordinal_position";
  const schemaBefore = (await f.pg.query(schemaQuery)).rows;
  const id = randomUUID(), versionId = randomUUID();
  await f.pg.query(`INSERT INTO arnaud_cms.fashion_projects
    (id, title, slug, body, cover_id, film_id, credits, year, edit_revision, first_published_at, _status)
    VALUES ($1, 'Native public', 'native', $2::jsonb, $3, $4, 'Native credits', '2025', 9, '2025-01-01T00:00:00Z', 'published')`, [id, JSON.stringify(body("Native live")), f.media[0], f.media[2]]);
  await f.pg.query(`INSERT INTO arnaud_cms._fashion_projects_v
    (id, parent_id, version_title, version_slug, version_body, version_cover_id, version_film_id,
     version_credits, version_year, version_edit_revision, version_first_published_at, version__status,
     version_created_at, version_updated_at, latest, autosave)
    VALUES ($1, $2, 'Native private', 'native', $3::jsonb, $4, $5, 'Private native credits', '2026', 9,
     '2025-01-01T00:00:00Z', 'draft', '2025-01-01T00:00:00Z', '2026-01-01T00:00:00Z', true, true)`, [versionId, id, JSON.stringify(body("Native draft", [f.media[1]])), f.media[1], f.media[2]]);
  await f.pg.query(`INSERT INTO arnaud_cms.fashion_projects_rels (parent_id, path, media_id, "order") VALUES ($1, 'gallery', $2, 1)`, [id, f.media[0]]);
  await f.pg.query(`INSERT INTO arnaud_cms._fashion_projects_v_rels (parent_id, path, media_id, "order") VALUES
    ($1, 'version.gallery', $2, 2), ($1, 'version.gallery', $3, 1),
    ($1, 'version.turntableFrames', $2, 1), ($1, 'version.mediaReferences', $3, 1)`, [versionId, f.media[0], f.media[1]]);
  const originalMain = (await f.pg.query("SELECT to_jsonb(p) - 'edit_revision' AS doc FROM arnaud_cms.fashion_projects p")).rows;
  const originalVersion = (await f.pg.query("SELECT to_jsonb(v) - 'latest' AS doc FROM arnaud_cms._fashion_projects_v v WHERE id = $1", [versionId])).rows;
  const originalRels = (await f.pg.query("SELECT * FROM arnaud_cms._fashion_projects_v_rels WHERE parent_id = $1 ORDER BY id", [versionId])).rows;
  const [draft] = await f.store.readDocuments("fashion-projects", "edit", id);
  assert.equal(draft.title, "Native private");
  assert.equal(draft.editRevision, 9);
  assert.equal(draft.isLive, true);
  assert.deepEqual(draft.gallery, [f.media[1], f.media[0]]);
  assert.deepEqual(draft.turntableFrames, [f.media[0]]);
  assert.deepEqual(draft.mediaReferences, [f.media[1]]);
  await f.store.writeDocument("fashion-projects", { action: "save", id, revision: 9, data: { title: "Custom private" } });
  assert.deepEqual((await f.pg.query("SELECT to_jsonb(p) - 'edit_revision' AS doc FROM arnaud_cms.fashion_projects p")).rows, originalMain);
  assert.deepEqual((await f.pg.query("SELECT to_jsonb(v) - 'latest' AS doc FROM arnaud_cms._fashion_projects_v v WHERE id = $1", [versionId])).rows, originalVersion);
  assert.deepEqual((await f.pg.query("SELECT * FROM arnaud_cms._fashion_projects_v_rels WHERE parent_id = $1 ORDER BY id", [versionId])).rows, originalRels);
  assert.equal((await f.store.readDocuments("fashion-projects", "live", id))[0].title, "Native public");
  assert.deepEqual((await f.pg.query(schemaQuery)).rows, schemaBefore);
});

test("settings arrays are batched, row IDs survive publication, and malformed relationships roll back", async t => {
  const f = await fixture();
  t.after(() => f.pg.close());
  const rows = Array.from({ length: 400 }, (_, i) => ({ id: `photo-${i}`, photographId: randomUUID() }));
  const first = (await f.store.writeDocument("site-settings", { action: "save", revision: 0, data: { colourPhotoIds: rows } }))!;
  assert.deepEqual((await f.store.readDocuments("site-settings", "edit"))[0].colourPhotoIds, rows);
  await f.store.writeDocument("site-settings", { action: "publish", revision: 1 });
  assert.deepEqual((await f.store.readDocuments("site-settings", "live"))[0].colourPhotoIds, first.colourPhotoIds);
  assert.equal(f.statements.filter(sql => sql.includes("jsonb_to_recordset")).length, 3, "one insert per nonempty array per destination");
  await assert.rejects(f.store.writeDocument("site-settings", { action: "save", revision: 2, data: { socialLinks: [{ id: "same", label: "One" }, { id: "same", label: "Two" }] } }), rejectStatus(400));
  assert.equal((await f.store.readDocuments("site-settings", "edit"))[0].editRevision, 2);
  const video = (await f.store.writeDocument("videos", { action: "publish", revision: 0, data: { title: "Film", slug: "rollback-film", gallery: [f.media[0]] } }))!;
  await assert.rejects(f.store.writeDocument("videos", { action: "save", id: String(video.id), revision: 1, data: { gallery: ["bad-media-id"] } }), rejectStatus(400));
  await assert.rejects(f.store.writeDocument("videos", { action: "publish", id: String(video.id), revision: 1, data: { title: "Must roll back", gallery: [randomUUID()] } }), rejectStatus(400));
  assert.equal((await f.store.readDocuments("videos", "edit", String(video.id)))[0].editRevision, 1);
  assert.deepEqual((await f.store.readDocuments("videos", "live", String(video.id)))[0].gallery, [f.media[0]]);
  assert.equal((await f.store.readHistory("videos", String(video.id))).length, 1);
  await assert.rejects(f.store.writeDocument("videos", { action: "save", revision: 0, data: { title: "Duplicate", slug: "rollback-film" } }), rejectStatus(409));
  assert.equal((await f.store.readDocuments("videos", "edit")).length, 1);
});

test("connection failures do not expose database diagnostics or replay writes", async () => {
  let attempts = 0;
  const store = createDocumentStore({
    CmsError, getPool: () => { attempts++; throw new Error("Synthetic private connection diagnostic"); },
    validateDocument: async () => assert.fail("Must not validate without a connection"),
    queueFirstPublication: async () => assert.fail("Must not queue without a connection"),
  });
  await assert.rejects(store.writeDocument("posts", { action: "save", revision: 0 }), error => {
    assert.ok(rejectStatus(503)(error));
    assert.doesNotMatch((error as Error).message, /private connection diagnostic/);
    return true;
  });
  assert.equal(attempts, 1);
});
