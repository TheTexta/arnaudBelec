import assert from "node:assert/strict";
import { test } from "node:test";
import { projectMediaUses } from "./projects";
import { validContactEmail, validPhotoId, validSocialUrl } from "./site-settings";
import { siteExpansionEnabled } from "./site-access";
import { getPublicProject, getPublicProjects, getPublicSiteSettings, toPublicProject, toPublicSiteSettings } from "../site/public";
import { defaultSiteSettings } from "../site/types";
import { homepageMediaUses, homepagePhotographs, validHomeColour } from "./homepage";
import { loadPublicPhotographs } from "../supabase-public";

const id = "12345678-1234-4234-8234-123456789abc";
const image = { id, filename: "image.png", verified: true, sha256: "a".repeat(64), mimeType: "image/png", alt: "An image", url: "https://private.invalid/signed", uploadIdentity: "secret-key" };

test("site expansion readiness is explicit; disabled public readers never initialize a database", async () => {
  const env = { ...process.env };
  try {
    assert.equal(siteExpansionEnabled({ ARNAUD_CMS_ENABLED: "true" }), false);
    assert.equal(siteExpansionEnabled({ ARNAUD_SITE_EXPANSION_ENABLED: "true" }), false);
    assert.equal(siteExpansionEnabled({ ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true" }), true);
    process.env.ARNAUD_CMS_ENABLED = "true";
    delete process.env.ARNAUD_SITE_EXPANSION_ENABLED;
    process.env.ARNAUD_CMS_DATABASE_URL = "postgresql://127.0.0.1:1/must-not-connect";
    assert.deepEqual(await getPublicProjects("video"), []);
    assert.equal(await getPublicProject("fashion", "fixture"), null);
    assert.deepEqual(await getPublicSiteSettings(), defaultSiteSettings);
  } finally { process.env = env; }
});

test("field validators accept only UUID curation, plain email and safe https/mail links", () => {
  assert.equal(validPhotoId(id), true);
  assert.equal(validPhotoId(""), true);
  assert.notEqual(validPhotoId("photo.jpg"), true);
  assert.equal(validContactEmail("arnaud@example.test"), true);
  assert.notEqual(validContactEmail("mailto:arnaud@example.test"), true);
  for (const url of ["https://example.test/path", "mailto:arnaud@example.test"]) assert.equal(validSocialUrl(url), true);
  for (const url of ["javascript:alert(1)", "http://example.test", "//example.test", "https://user:password@example.test", "mailto:arnaud@example.test?body=bad", "mailto:", "https://example.test\n"]) assert.notEqual(validSocialUrl(url), true, url);
});

test("project references include plain ordered IDs and Lexical uploads, never client mediaReferences", () => {
  const uses = projectMediaUses({ cover: id, film: id, gallery: [id], turntableFrames: [id, id], body: { root: { type: "root", children: [{ type: "upload", relationTo: "media", value: id }] } }, mediaReferences: ["forged"] });
  assert.deepEqual(uses.map(use => use.kind), ["image", "video", "image", "image", "image", undefined]);
  assert.deepEqual(projectMediaUses({}), []);
  assert.throws(() => projectMediaUses({ cover: image }), /verified media/);
  assert.throws(() => projectMediaUses({ gallery: id }), /images/);
  assert.throws(() => projectMediaUses({ body: { root: { type: "root", children: [{ type: "upload", relationTo: "cms-users", value: id }] } } }));
});

test("public DTOs omit private media metadata, preserve frame order and isolate curation lists", () => {
  const raw = { id, title: "Fixture", cover: image, turntableFrames: [{ ...image, id: "second" }, image], body: { root: { type: "root", children: [{ type: "upload", relationTo: "media", value: image }] } } };
  const project = toPublicProject(raw, "fashion");
  assert.equal(project.cover?.url, "/api/cms/media/file/image.png");
  assert.deepEqual(project.turntableFrames.map(frame => frame.id), ["second", id]);
  assert.doesNotMatch(JSON.stringify(project), /secret-key|sha256|private.invalid|uploadIdentity/);
  assert.equal(raw.body.root.children[0].value.uploadIdentity, "secret-key", "Mapping must not mutate source documents");
  const settings = toPublicSiteSettings({ colourPhotoIds: [{ photographId: id }, { photographId: id }], monochromePhotoIds: [], ambientAudio: { ...image, mimeType: "audio/mpeg" }, newsletterEnabled: false });
  assert.deepEqual(settings.colourPhotoIds, [id]);
  assert.deepEqual(settings.monochromePhotoIds, []);
  assert.equal(settings.newsletterEnabled, false);
  const home = toPublicSiteSettings({ homepage: { palette: { fluidA: "url(bad)", background: "#000000" }, photography: { source: "media", image }, journal: { source: "none", image } } });
  assert.equal(home.homepage.palette.fluidA, "#ff278f");
  assert.equal(home.homepage.photography.image?.url, "/api/cms/media/file/image.png");
  assert.equal(home.homepage.journal.image, null);
  assert.doesNotMatch(JSON.stringify(home), /secret-key|sha256|private.invalid|uploadIdentity/);
});

test("homepage validates palette/source values and tracks only active image references", async () => {
  assert.equal(validHomeColour("#FF278F"), true);
  assert.notEqual(validHomeColour("red"), true);
  assert.deepEqual(await homepageMediaUses({ photography: { source: "none", image: id }, journal: { source: "media", image: id } }, true), [{ id, kind: "image" }]);
  await assert.rejects(homepageMediaUses({ palette: { fluidA: "bad" } }, true), /hex colour/);
  await assert.rejects(homepageMediaUses({ photography: { source: "media" } }, true), /Choose an image/);
  await assert.rejects(homepageMediaUses({ photography: { source: "unsafe" } }, false), /supported image source/);
  await assert.rejects(homepageMediaUses({ photography: { source: "media", image } }, false), /Media library/);
});

test("homepage photograph picker returns the narrow application-owned contract", async () => {
  const env = { ...process.env }, fetch = globalThis.fetch;
  try {
    Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://catalogue.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-only" });
    globalThis.fetch = async input => {
      assert.match(String(input), /^https:\/\/catalogue\.example\.test\/rest\/v1\/arnaud_photographs\?/);
      return Response.json([{ id, filename: "fixture.png", title: "Fixture photograph", alt_text: "A photograph", storage_path: `uploads/${id}.png`, storage_provider: "r2", image_width: 12, image_height: 8 }]);
    };
    assert.deepEqual(await homepagePhotographs(), [{ id, title: "Fixture photograph", url: `https://media.dextery.dev/arnaudbelec/uploads/${id}.png` }]);
  } finally { process.env = env; globalThis.fetch = fetch; }
});

test("Studio distinguishes an empty catalogue from an unavailable catalogue and legacy bucket", async t => {
  const env = { ...process.env }, fetch = globalThis.fetch;
  t.after(() => { process.env = env; globalThis.fetch = fetch; });
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://catalogue.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-only" });
  globalThis.fetch = async () => Response.json([]);
  assert.deepEqual(await homepagePhotographs(), []);

  globalThis.fetch = async input => String(input).includes("/rest/") ? Response.json([]) : new Response(null, { status: 503 });
  await assert.rejects(homepagePhotographs(), { status: 503 });
  globalThis.fetch = async () => new Response(null, { status: 503 });
  await assert.rejects(homepagePhotographs(), { status: 503 });
  await assert.rejects(homepageMediaUses({ photography: { source: "photograph", photographId: id } }, true), { status: 503 });
  assert.deepEqual(await loadPublicPhotographs(), []);
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  await assert.rejects(homepagePhotographs(), { status: 503 });
  assert.deepEqual(await loadPublicPhotographs(), []);
});
