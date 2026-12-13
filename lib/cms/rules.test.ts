import assert from "node:assert/strict";
import { test } from "node:test";
import type { PoolClient } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { validateDocument } from "./rules";
import { validateContent, safeContentUrl } from "./content";
import type { Doc } from "./model";

const image = "12345678-1234-4234-8234-123456789abc";
const film = "22345678-1234-4234-8234-123456789abc";
const audio = "32345678-1234-4234-8234-123456789abc";
const missing = "42345678-1234-4234-8234-123456789abc";
const video = "52345678-1234-4234-8234-123456789abc";
const body = (text = "", media: string[] = []) => ({ root: { type: "root", direction: null, format: "", indent: 0, version: 1, children: [
  { type: "paragraph", version: 1, direction: null, format: "", indent: 0, children: [{ type: "text", version: 1, text, format: 0, detail: 0, mode: "normal", style: "" }] },
  ...media.map(value => ({ type: "upload", version: 3, relationTo: "media", value, fields: {} })),
] } });
const linkBody = (fields: Doc) => ({ root: { type: "root", children: [{ type: "paragraph", children: [{ type: "link", fields, children: [{ type: "text", text: "Link" }] }] }] } });
const palette = { mode: "custom", background: "#112233", colourA: "#AABBCC", colourB: "#445566", accent: "#778899" };

test("plain document rules enforce publication against an isolated existing-table fixture", async t => {
  const fixture = await PGlite.create();
  const db = { query: (query: string, values: unknown[]) => fixture.query(query, values) } as PoolClient;
  try {
    await fixture.exec(`create schema arnaud_cms;
      create table arnaud_cms.media (id uuid primary key, verified boolean, sha256 text, mime_type text, alt text);
      create table arnaud_cms.videos (id uuid primary key, _status text);`);
    for (const [id, mime] of [[image, "image/png"], [film, "video/mp4"], [audio, "audio/mpeg"]]) {
      await fixture.query("insert into arnaud_cms.media values ($1, true, $2, $3, 'Fixture description')", [id, "a".repeat(64), mime]);
    }
    await fixture.query("insert into arnaud_cms.videos values ($1, 'published')", [video]);
    await t.test("journal derives references, preserves Lexical JSON, generates draft slugs and drops caller metadata", async () => {
      const input = { title: "A journal entry", slug: "fixture", body: body("Words", [image, image]), mediaReferences: [film], editRevision: 99, firstPublishedAt: "forged", _status: "published" };
      const doc = await validateDocument(db, "posts", input, true);
      assert.deepEqual(doc.mediaReferences, [image]);
      assert.deepEqual(doc.body, input.body);
      assert.equal(doc.title, input.title);
      for (const key of ["editRevision", "firstPublishedAt", "_status"]) assert.equal(doc[key], undefined);
      assert.deepEqual(input.mediaReferences, [film], "Validation must not rewrite the submitted object");
      const draft = await validateDocument(db, "posts", { slug: "   " }, false);
      assert.match(String(draft.slug), /^post-[a-f0-9-]{36}$/);
      assert.equal(draft.title, "Untitled");
      assert.equal(draft.body, null);
      assert.deepEqual(draft.mediaReferences, []);
      for (const input of [{ body: body() }, { body: body("  ") }, { title: null, body: body("Words") }, { title: " ", body: body("Words") }, { title: {}, body: body("Words") }, { title: "x".repeat(201), body: body("Words") }, { slug: "Bad Slug", body: body("Words") }, { excerpt: "x".repeat(501), body: body("Words") }]) {
        await assert.rejects(validateDocument(db, "posts", input, true));
      }
    });
    await t.test("every active media original needs an existing verified digest and the correct MIME family", async () => {
      await assert.rejects(validateDocument(db, "posts", { body: body("", [missing]) }, true), /verified original/);
      await assert.rejects(validateDocument(db, "fashion-projects", { cover: film }, false), /image media/);
      await assert.rejects(validateDocument(db, "fashion-projects", { film: image }, true), /video media/);
      for (const [column, value] of [["verified", false], ["sha256", "forged"], ["mime_type", "application/javascript"]]) {
        await fixture.query(`update arnaud_cms.media set ${column} = $1 where id = $2`, [value, image]);
        await assert.rejects(validateDocument(db, "posts", { body: body("", [image]) }, true), /verified original|image, video or audio/);
        await fixture.query("update arnaud_cms.media set verified = true, sha256 = $1, mime_type = 'image/png' where id = $2", ["a".repeat(64), image]);
      }
      await fixture.query("update arnaud_cms.media set alt = '' where id = $1", [image]);
      assert.deepEqual((await validateDocument(db, "posts", { body: body("", [image]) }, false)).mediaReferences, [image]);
      await assert.rejects(validateDocument(db, "posts", { body: body("", [image]) }, true), /image description/);
      await fixture.query("update arnaud_cms.media set alt = 'Restored description' where id = $1", [image]);
    });
    await t.test("video source selection validates only the active primary and retains inactive originals without grants", async () => {
      const uploaded = await validateDocument(db, "videos", { film }, true);
      assert.equal(uploaded.videoSource, "upload");
      assert.deepEqual(uploaded.mediaReferences, [film]);
      await assert.rejects(validateDocument(db, "videos", { videoSource: "upload", body: body("Words") }, true), /primary film/);
      const youtube = await validateDocument(db, "videos", { videoSource: "youtube", youtubeUrl: "dQw4w9WgXcQ", film: missing }, true);
      assert.equal(youtube.youtubeUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      assert.equal(youtube.film, missing);
      assert.deepEqual(youtube.mediaReferences, []);
      const retained = await validateDocument(db, "videos", { videoSource: "none", film: missing, youtubeUrl: "inactive unfinished URL", body: body("Words", [image]) }, true);
      assert.equal(retained.film, missing);
      assert.deepEqual(retained.mediaReferences, [image]);
      for (const videoSource of ["bad", ["youtube"], {}]) await assert.rejects(validateDocument(db, "videos", { videoSource }, false), /primary video source/);
      for (const youtubeUrl of ["javascript:alert(1)", "https://evil.example/watch?v=dQw4w9WgXcQ", "https://youtube.com/watch?v=short"]) await assert.rejects(validateDocument(db, "videos", { videoSource: "youtube", youtubeUrl }, true), /YouTube/);
      await assert.rejects(validateDocument(db, "videos", { videoSource: "none", film }, true), /Add text or verified media/);
      await assert.rejects(validateDocument(db, "fashion-projects", { film: missing, videoSource: "none" }, true), /verified original/);
      await assert.rejects(validateDocument(db, "videos", { cover: { id: image } }, false), /verified media/);
      await assert.rejects(validateDocument(db, "videos", { gallery: image }, false), /images/);
      await assert.rejects(validateDocument(db, "videos", { gallery: [null] }, false), /verified media/);
      const ordered = await validateDocument(db, "fashion-projects", { cover: image, gallery: [image, image], turntableFrames: [image], credits: "Credits", year: "2026" }, true);
      assert.deepEqual(ordered.gallery, [image, image], "Reading/frame order is not deduplicated");
      assert.deepEqual(ordered.mediaReferences, [image], "Only the access index is deduplicated");
    });
    await t.test("page palettes permit incomplete private drafts but never incomplete custom publication", async () => {
      for (const kind of ["posts", "fashion-projects"] as const) {
        assert.deepEqual((await validateDocument(db, kind, { body: body("Words"), palette }, true)).palette, palette);
        assert.deepEqual((await validateDocument(db, kind, { palette: { mode: "custom" } }, false)).palette, { mode: "custom" });
        await assert.rejects(validateDocument(db, kind, { body: body("Words"), palette: { ...palette, accent: "red" } }, true), /hex colour/);
        await assert.rejects(validateDocument(db, kind, { palette: { mode: ["inherit"] } }, false), /section palette/);
      }
    });
    await t.test("settings validate complete merged fields, audio, current video selections and active homepage media", async () => {
      const settings = {
        intro: "Intro", contactEmail: "arnaud@example.test", socialLinks: [{ label: "Site", url: "https://example.test" }],
        featuredPhotoId: image, colourPhotoIds: [{ photographId: image }], monochromePhotoIds: [], ambientAudio: audio,
        videoPage: { heading: "Films", intro: "Intro", featuredVideo: video, orderedVideos: [{ video }] },
        homepage: { photography: { source: "none", image: missing }, journal: { source: "media", image } }, newsletterEnabled: false,
        mediaReferences: [film],
      };
      const doc = await validateDocument(db, "site-settings", settings, true);
      assert.deepEqual(doc.mediaReferences, [audio, image]);
      assert.equal((doc.homepage as Doc).photography && ((doc.homepage as Doc).photography as Doc).image, missing);
      for (const invalid of [
        { contactEmail: "mailto:arnaud@example.test" }, { contactEmail: "a".repeat(321) }, { intro: "x".repeat(5001) },
        { featuredPhotoId: "invalid" }, { colourPhotoIds: [{ photographId: "invalid" }] },
        { socialLinks: [{ label: "", url: "https://example.test" }] }, { socialLinks: [{ label: "X", url: "javascript:alert(1)" }] },
        { socialLinks: Array.from({ length: 51 }, () => ({ label: "X", url: "https://example.test" })) },
        { newsletterEnabled: "true" }, { ambientAudio: image }, { homepage: { journal: { source: "media", image: film } } },
      ]) await assert.rejects(validateDocument(db, "site-settings", { ...settings, ...invalid }, true));
      await fixture.query("update arnaud_cms.videos set _status = 'draft' where id = $1", [video]);
      await assert.rejects(validateDocument(db, "site-settings", settings, true), /currently be published/);
      assert.deepEqual((await validateDocument(db, "site-settings", settings, false)).mediaReferences, [audio, image]);
    });
    await t.test("homepage photographs must still be publicly available and have alt text", async () => {
      const env = { ...process.env }, fetch = globalThis.fetch;
      try {
        Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://catalogue.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-only" });
        let selectedId = image, alt = "A published photograph";
        globalThis.fetch = async input => {
          assert.match(String(input), /^https:\/\/catalogue\.example\.test\/rest\/v1\/arnaud_photographs\?/);
          return Response.json([{ id: selectedId, filename: "fixture.png", alt_text: alt, storage_path: `uploads/${image}.png`, storage_provider: "r2", image_width: 12, image_height: 8 }]);
        };
        const settings = { homepage: { photography: { source: "photograph", photographId: image } } };
        assert.deepEqual((await validateDocument(db, "site-settings", settings, true)).mediaReferences, []);
        alt = "";
        await assert.rejects(validateDocument(db, "site-settings", settings, true), /alt text/);
        selectedId = missing;
        await assert.rejects(validateDocument(db, "site-settings", settings, true), /unavailable/);
        assert.deepEqual((await validateDocument(db, "site-settings", settings, false)).mediaReferences, []);
      } finally { process.env = env; globalThis.fetch = fetch; }
    });
    await t.test("infrastructure failures propagate without being disguised as field errors", async () => {
      const unavailable = new Error("Database unavailable");
      const failing = { query: async () => { throw unavailable; } } as unknown as PoolClient;
      await assert.rejects(validateDocument(failing, "posts", { body: body("", [image]) }, true), error => error === unavailable);
    });
  } finally { await fixture.close(); }
});

test("untrusted Lexical nodes, media, links and resource bounds are validated even in private drafts", async () => {
  const db = { query: () => assert.fail("Invalid content must fail before querying media") } as unknown as PoolClient;
  for (const url of ["https://example.test/path", "http://example.test", "mailto:arnaud@example.test", "tel:+33123456789", "/blog/fixture", "#chapter"]) {
    assert.equal(safeContentUrl(url), true);
    assert.equal(validateContent(linkBody({ linkType: "custom", url, newTab: true })).hasText, true);
  }
  assert.deepEqual(validateContent(linkBody({ linkType: "internal", doc: { relationTo: "posts", value: image }, newTab: false })).mediaReferences, []);
  assert.deepEqual(validateContent({ root: { type: "root", children: [
    { type: "upload", version: 3, relationTo: "media", value: image, fields: null },
  ] } }).mediaReferences, [image]);
  const formatted = { root: { type: "root", direction: "ltr", format: "", indent: 0, version: 1, children: [
    { type: "heading", tag: "h2", children: [{ type: "text", text: "Heading", format: 1024, detail: 0, mode: "normal", style: "" }] },
    { type: "quote", children: [{ type: "paragraph", children: [{ type: "text", text: "Quoted" }, { type: "tab", text: "\t" }, { type: "linebreak" }] }] },
    { type: "list", tag: "ol", listType: "number", start: 1, children: [{ type: "listitem", value: 1, children: [{ type: "text", text: "First" }] }] },
    { type: "list", tag: "ul", listType: "check", start: 1, children: [{ type: "listitem", value: 1, checked: true, children: [{ type: "text", text: "Checked" }] }] },
    { type: "horizontalrule" },
    { type: "autolink", fields: { linkType: "custom", url: "https://example.test", newTab: false }, children: [{ type: "text", text: "Automatic link" }] },
  ] } };
  const unchanged = structuredClone(formatted);
  assert.equal(validateContent(formatted).hasText, true);
  assert.deepEqual(formatted, unchanged, "Supported legacy node formatting is not rewritten");
  for (const url of ["javascript:alert(1)", "data:text/html,bad", "//evil.example", "/\\evil.example", "https://user:password@example.test", "https://example.test\n", "mailto:arnaud@example.test?body=bad", "file:///etc/passwd"]) {
    assert.equal(safeContentUrl(url), false);
    await assert.rejects(validateDocument(db, "posts", { body: linkBody({ linkType: "custom", url }) }, false), /safe.*link/);
  }
  const invalid: unknown[] = [
    [], {}, { root: { type: "root" } }, { root: { type: "root", children: [null] } },
    { root: { type: "root", children: [{ type: "html", html: "<script>bad</script>" }] } },
    { root: { type: "root", children: [{ type: "upload", relationTo: "media", value: { id: image } }] } },
    { root: { type: "root", children: [{ type: "upload", relationTo: "cms-users", value: image }] } },
    { root: { type: "root", children: [{ type: "text", text: "Hello", children: [{ type: "upload", relationTo: "media", value: image }] }] } },
    { root: { type: "root", children: [{ type: "text", text: 1 }] } },
    { root: { type: "root", children: [{ type: "paragraph", format: {}, children: [] }] } },
    { root: { type: "root", children: [{ type: "text", text: "Hello", mode: ["normal"] }] } },
    { root: { type: "root", children: [{ type: "heading", tag: "script", children: [] }] } },
    { root: { type: "root", children: [{ type: "heading", tag: ["h2"], children: [] }] } },
    { root: { type: "root", children: [{ type: "list", listType: ["bullet"], children: [] }] } },
    { root: { type: "root", children: [{ type: "text", text: "Hello", style: "background:url(javascript:bad)" }] } },
    linkBody({ linkType: "internal", doc: { relationTo: "cms-users", value: image } }),
    linkBody({ linkType: "internal", doc: { relationTo: "posts", value: { id: image, slug: "forged" } } }),
    linkBody({ linkType: "custom", url: "https://example.test", doc: { relationTo: "posts", value: { id: image } } }),
    linkBody({ linkType: "custom", url: "https://example.test", newTab: "yes" }),
    body("x".repeat(1024 * 1024)),
    { root: { type: "root", children: Array.from({ length: 10001 }, () => ({ type: "linebreak" })) } },
  ];
  let deep: Doc = { type: "text", text: "Deep" };
  for (let depth = 0; depth < 101; depth++) deep = { type: "paragraph", children: [deep] };
  invalid.push({ root: { type: "root", children: [deep] } });
  const cyclic: Doc = { root: {} };
  cyclic.root = cyclic;
  invalid.push(cyclic);
  for (const value of invalid) await assert.rejects(validateDocument(db, "posts", { body: value }, false));
});
