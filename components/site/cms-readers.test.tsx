import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, beforeEach, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { RichTextBody } from "@/lib/site/content-types";
import { defaultSiteSettings } from "@/lib/site/types";

type Raw = Record<string, unknown>;
type Fixture = {
  enabled: boolean; expansion: boolean;
  live: Record<string, Raw[]>; edit: Record<string, Raw[]>;
  media: Raw[]; permitted: Set<string>;
  reads: [string, string, unknown][]; mediaReads: [string[], string][];
  failure?: Error;
};
const host = globalThis as typeof globalThis & { __arnaudPublicReaders: Fixture };
const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/\/cms\/store(?:\.ts)?$/.test(specifier)) return { url: moduleUrl(`
      export async function readDocuments(kind, mode, id) {
        const state = globalThis.__arnaudPublicReaders;
        state.reads.push([kind, mode, id]);
        if (state.failure) throw state.failure;
        return structuredClone((state[mode][kind] || []).filter(doc => !id || doc.id === id));
      }`), shortCircuit: true };
    if (/\/cms\/media(?:\.ts)?$/.test(specifier)) return { url: moduleUrl(`
      export async function getMedia(ids, scope) {
        const state = globalThis.__arnaudPublicReaders;
        state.mediaReads.push([ids, scope]);
        return structuredClone(state.media.filter(row => ids.includes(row.id) && (scope === "edit" || state.permitted.has(row.id))));
      }`), shortCircuit: true };
    if (/\/cms\/session(?:\.ts)?$/.test(specifier)) return { url: moduleUrl("export const cmsEnabled = () => globalThis.__arnaudPublicReaders.enabled;"), shortCircuit: true };
    if (/\/cms\/site-access(?:\.ts)?$/.test(specifier)) return { url: moduleUrl(`
      export const projectCollections = {video:"videos", fashion:"fashion-projects"};
      export const siteExpansionEnabled = () => globalThis.__arnaudPublicReaders.enabled && globalThis.__arnaudPublicReaders.expansion;
    `), shortCircuit: true };
    if (specifier === "next/navigation") return { url: moduleUrl('export const useSearchParams = () => null; export const notFound = () => {throw new Error("Synthetic not found")};'), shortCircuit: true };
    if (specifier === "@/app/non-photo-fonts") return { url: moduleUrl('export const nonPhotoFonts = "synthetic-font";'), shortCircuit: true };
    if (specifier.endsWith(".css")) return { url: moduleUrl("export default {};"), shortCircuit: true };
    if (specifier === "next/link") return { url: moduleUrl(`import {createElement} from ${JSON.stringify(import.meta.resolve("react"))}; export default function Link({children, prefetch, transitionTypes, onNavigate, ...props}) {return createElement("a", props, children)}`), shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
after(() => hooks.deregister());
const { publishedPost, publishedPosts } = await import("@/lib/blog/public");
const { getPublicProject, getPublicProjects, getPublicSiteSettings } = await import("@/lib/site/public");
const { default: CmsPreview } = await import("@/components/previews/CmsPreview");
const { default: BlogContent } = await import("@/app/blog/content");
const { safeLink } = await import("@/lib/site/content");
const { ProjectFeed } = await import("./ProjectFeed");
const { ProjectRoute } = await import("./ProjectRoute");

const id = "12345678-1234-4234-8234-123456789abc";
const secondId = "22345678-1234-4234-8234-123456789abc";
const thirdId = "32345678-1234-4234-8234-123456789abc";
const secret = "PRIVATE-STORAGE-AND-DRAFT-SECRET";
const body = (children: Raw[] = []): RichTextBody => ({
  root: { type: "root", version: 1, direction: null, format: "", indent: 0, children: children.map(node => ({ version: 1, ...node } as RichTextBody["root"]["children"][number])) },
});
const upload = (value: unknown) => ({ type: "upload", relationTo: "media", value, fields: { private: secret } });
const link = (value: unknown, relationTo = "posts") => ({ type: "link", fields: { linkType: "internal", doc: { relationTo, value }, private: secret }, children: [{ type: "text", version: 1, text: "Linked entry" }] });
const post = (extra: Raw = {}): Raw => ({
  id, _status: "published", title: "Synthetic journal", slug: "synthetic-journal", excerpt: "Synthetic introduction",
  body: body(), editRevision: 5, firstPublishedAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z", createdAt: "2025-12-01T00:00:00.000Z", ...extra,
});
const media = (extra: Raw = {}): Raw => ({
  id, verified: true, filename: "synthetic original.jpg", mimeType: "image/jpeg", alt: "Synthetic image", caption: "Synthetic caption",
  width: 1200, height: 800, prefix: secret, _objectKey: secret, storageKey: secret, sha256: secret, uploadIdentity: secret, url: `https://private.invalid/${secret}`,
  ...extra,
});

beforeEach(() => {
  host.__arnaudPublicReaders = { enabled: true, expansion: true, live: {}, edit: {}, media: [], permitted: new Set(), reads: [], mediaReads: [] };
});

test("disabled readers and invalid public slugs never consult the store", async () => {
  const fixture = host.__arnaudPublicReaders;
  fixture.enabled = false;
  assert.deepEqual(await publishedPosts(1), { posts: [], more: false });
  assert.equal(await publishedPost("entry"), null);
  assert.deepEqual(await getPublicProjects("fashion"), []);
  assert.equal(await getPublicProject("video", "entry"), null);
  assert.deepEqual(await getPublicSiteSettings(), defaultSiteSettings);
  await assert.rejects(CmsPreview({ view: "preview", query: { id } }), /not found/);
  fixture.enabled = true;
  for (const slug of ["../draft", "has spaces", "x".repeat(101), ""]) {
    assert.equal(await publishedPost(slug), null);
    assert.equal(await getPublicProject("fashion", slug), null);
  }
  assert.deepEqual(fixture.reads, []);
});

test("journal summaries preserve publication ordering, pagination and their narrow public shape", async () => {
  const fixture = host.__arnaudPublicReaders;
  fixture.live.posts = Array.from({ length: 43 }, (_, index) => post({ id: `synthetic-${String(index).padStart(3, "0")}`, secret, body: body([upload(media())]) }));
  fixture.live.posts.push(post({ id: "draft", _status: "draft", title: secret }));
  const first = await publishedPosts(1), second = await publishedPosts(2), third = await publishedPosts(3);
  assert.equal(first.posts.length, 20); assert.equal(second.posts.length, 20); assert.equal(third.posts.length, 3);
  assert.equal(first.more, true); assert.equal(second.more, true); assert.equal(third.more, false);
  assert.equal(first.posts[0].id, "synthetic-042");
  assert.deepEqual(Object.keys(first.posts[0]).sort(), ["excerpt", "firstPublishedAt", "id", "slug", "title", "updatedAt"].sort());
  assert.doesNotMatch(JSON.stringify([first, second, third]), new RegExp(secret));
  assert.deepEqual(fixture.mediaReads, []);
  assert.ok(fixture.reads.every(([, scope]) => scope === "live"));
});

test("journal hydration authorizes IDs, resolves only published links, and strips every populated secret", async () => {
  const fixture = host.__arnaudPublicReaders;
  const raw = post({ body: { ...body([
    { type: "paragraph", private: secret, children: [
      { type: "text", version: 1, text: "Safe prose", format: 3, private: secret, style: `background:url(${secret})` },
      link({ id: secondId, slug: "forged", body: secret }),
      link(thirdId), link({ id: thirdId, slug: secret }, "cms-users"),
      { type: "link", fields: { linkType: "custom", url: "javascript:alert(1)" }, children: [{ type: "text", version: 1, text: "Unsafe URL" }] },
    ] },
    upload({ ...media(), id, verified: true }),
    upload(secondId), upload(thirdId),
    { type: "upload", relationTo: "cms-users", value: { id, secret } },
  ]), private: secret }, secret, mediaReferences: [secret] });
  fixture.live.posts = [raw, post({ id: secondId, slug: "published-target", secret }), post({ id: thirdId, slug: "private-target", title: secret, _status: "draft" })];
  fixture.media = [media(), media({ id: secondId, mimeType: "video/mp4", filename: "synthetic.mp4" }), media({ id: thirdId, mimeType: "audio/ogg", filename: "synthetic.ogg" })];
  fixture.permitted = new Set([id, secondId, thirdId]);
  const published = await publishedPost("synthetic-journal");
  assert.ok(published);
  assert.equal(published.editRevision, 5);
  const serialized = JSON.stringify(published);
  assert.doesNotMatch(serialized, /PRIVATE-STORAGE|private.invalid|forged|private-target|javascript:|uploadIdentity|sha256|storageKey|_objectKey/);
  assert.match(serialized, /published-target/);
  const html = renderToStaticMarkup(<BlogContent body={published.body} />);
  assert.match(html, /<em><strong>Safe prose<\/strong><\/em>/);
  assert.match(html, /href="\/blog\/published-target"/);
  assert.match(html, /href="#"/);
  assert.match(html, /src="\/api\/cms\/media\/file\/synthetic%20original.jpg"/);
  assert.match(html, /<video[^>]*controls=""/);
  assert.match(html, /<audio[^>]*controls=""/);
  assert.doesNotMatch(html, /PRIVATE-STORAGE|private.invalid|javascript:/);
  assert.deepEqual(raw.body, fixture.live.posts[0].body);
});

test("withdrawals and changed media permission take effect on the very next read", async () => {
  const fixture = host.__arnaudPublicReaders;
  fixture.live.posts = [post({ body: body([upload(id)]) })];
  fixture.live["fashion-projects"] = [post({ slug: "synthetic-fashion", cover: id, gallery: [id] })];
  fixture.media = [media()]; fixture.permitted.add(id);
  assert.match(JSON.stringify(await publishedPost("synthetic-journal")), /synthetic%20original.jpg/);
  assert.ok((await getPublicProject("fashion", "synthetic-fashion"))?.cover);
  fixture.permitted.clear();
  const published = await publishedPost("synthetic-journal");
  assert.ok(published); assert.equal(published.body.root.children[0].value, null);
  const project = await getPublicProject("fashion", "synthetic-fashion");
  assert.ok(project); assert.equal(project.cover, null); assert.deepEqual(project.gallery, []);
  fixture.live.posts = []; fixture.live["fashion-projects"] = [];
  assert.equal(await publishedPost("synthetic-journal"), null);
  assert.equal(await getPublicProject("fashion", "synthetic-fashion"), null);
  assert.equal(fixture.mediaReads.length, 4);
  assert.ok(fixture.mediaReads.every(([, scope]) => scope === "live"));
});

test("project lists retain the 100-item feed and explicitly curated older live videos only", async () => {
  const fixture = host.__arnaudPublicReaders;
  fixture.live.videos = Array.from({ length: 105 }, (_, index) => post({
    id: `video-${String(index).padStart(3, "0")}`, slug: `video-${index}`, cover: id, gallery: [id], body: body([upload(id)]),
  }));
  fixture.live.videos.push(post({ id: "draft", _status: "draft", title: secret }));
  fixture.media = [media()]; fixture.permitted.add(id);
  const projects = await getPublicProjects("video", ["video-000", "draft", "video-000"]);
  assert.equal(projects.length, 101);
  assert.equal(projects[0].id, "video-104");
  assert.equal(projects.at(-1)?.id, "video-000");
  assert.ok(projects.every(project => project.gallery[0]?.url === "/api/cms/media/file/synthetic%20original.jpg" && !project.body.root.children.length));
  assert.ok(projects.every(project => project.cover?.url === "/api/cms/media/file/synthetic%20original.jpg"));
  assert.doesNotMatch(JSON.stringify(projects), new RegExp(secret));
  fixture.expansion = false;
  assert.deepEqual(await getPublicProjects("video"), []);
  assert.deepEqual(await getPublicProjects("video", [], "video-0"), []);
  assert.deepEqual(fixture.reads, [["videos", "live", undefined]]);
});

test("Hide details and direct links keep a published film outside the 100 newest in programme order", async () => {
  const fixture = host.__arnaudPublicReaders;
  const fullNotes = "Details only for the selected older film";
  fixture.live.videos = Array.from({ length: 105 }, (_, index) => post({
    id: `video-${String(index).padStart(3, "0")}`, slug: `video-${index}`, title: `Film ${index}`,
  }));
  Object.assign(fixture.live.videos[2], {
    cover: id,
    body: body([{ type: "paragraph", children: [{ type: "text", text: fullNotes, version: 1 }] }, upload(secondId)]),
  });
  fixture.live.videos.push(post({ id: "draft", _status: "draft", slug: "draft", title: secret }));
  fixture.live["site-settings"] = [{
    _status: "published", videoPage: { featuredVideo: "video-001", orderedVideos: [{ video: "video-003" }, { video: "draft" }] },
  }];
  fixture.media = [media(), media({ id: secondId, filename: "body-only.jpg" })];
  fixture.permitted = new Set([id, secondId]);
  const { videoPage } = await getPublicSiteSettings();
  const detail = renderToStaticMarkup(await ProjectRoute({ kind: "video", slug: "video-2" }));
  assert.match(detail, /href="\/video\?film=video-2"[^>]*>Hide details/);
  assert.ok(detail.includes(fullNotes));

  fixture.reads.length = 0;
  fixture.mediaReads.length = 0;
  const landing = renderToStaticMarkup(await ProjectFeed({ kind: "video", videoPage, initialSlug: "video-2" }));
  assert.equal(landing.match(/<h2>(.*?)<\/h2>/)?.[1], "Film 2");
  const programme = (html: string) => Array.from(html.matchAll(/class="project-programme-item"[^>]*href="\/video\/([^"]+)"/g), match => match[1]);
  const expected = ["video-1", "video-3", ...Array.from({ length: 100 }, (_, index) => `video-${104 - index}`), "video-2"];
  assert.deepEqual(programme(detail), expected);
  assert.deepEqual(programme(landing), expected);
  assert.ok(!landing.includes(fullNotes));
  assert.deepEqual(fixture.reads, [["videos", "live", undefined]]);
  assert.deepEqual(fixture.mediaReads, [[[id], "live"]]);

  const draftLink = renderToStaticMarkup(await ProjectFeed({ kind: "video", videoPage, initialSlug: "draft" }));
  assert.equal(draftLink.match(/<h2>(.*?)<\/h2>/)?.[1], "Film 1");
  assert.ok(!draftLink.includes(secret));
});

test("settings hydrate only authorized homepage/audio media and keep an intro-only outage fallback", async () => {
  const fixture = host.__arnaudPublicReaders;
  fixture.live["site-settings"] = [{
    _status: "published", intro: "Fresh public introduction", contactEmail: "synthetic@example.invalid",
    ambientAudio: secondId, newsletterEnabled: true, featuredPhotoId: "synthetic-photo",
    homepage: { photography: { source: "media", image: id }, journal: { source: "media", image: secondId } },
    videoPage: { featuredVideo: { id, secret }, orderedVideos: [{ video: secondId }] },
  }];
  fixture.media = [media(), media({ id: secondId, mimeType: "audio/ogg", filename: "synthetic.ogg" })];
  fixture.permitted = new Set([id, secondId]);
  const settings = await getPublicSiteSettings();
  assert.ok(settings.homepage.photography.image); assert.equal(settings.homepage.journal.image, null);
  assert.match(settings.ambientAudio?.url ?? "", /synthetic.ogg/);
  assert.doesNotMatch(JSON.stringify(settings), new RegExp(secret));
  fixture.failure = Object.assign(new Error("Synthetic offline database"), { code: "ECONNRESET" });
  assert.deepEqual(await getPublicSiteSettings(), { ...defaultSiteSettings, intro: settings.intro, contactEmail: "" });
  fixture.failure = undefined; fixture.live["site-settings"] = [{ _status: "draft", intro: secret }];
  assert.deepEqual(await getPublicSiteSettings(), defaultSiteSettings);
  fixture.failure = Object.assign(new Error("Synthetic offline database"), { code: "ECONNRESET" });
  await assert.rejects(getPublicSiteSettings(), /offline database/);
});

test("post and project previews read latest drafts and use authenticated media IDs without raw metadata", async () => {
  const fixture = host.__arnaudPublicReaders;
  fixture.edit.posts = [post({ _status: "draft", title: "Unpublished synthetic journal", body: body([upload(id), link(secondId)]) }), post({ id: secondId, _status: "draft", slug: "draft-link" })];
  fixture.edit["fashion-projects"] = [post({ _status: "draft", cover: id, gallery: [secondId, id], turntableFrames: [id, secondId], body: body([upload(secondId)]) })];
  fixture.media = [media(), media({ id: secondId, filename: "second.jpg" })];
  const journal = renderToStaticMarkup(await CmsPreview({ view: "preview", query: { id } }));
  assert.match(journal, /Unpublished synthetic journal/);
  assert.match(journal, /href="\/blog\/draft-link"/);
  assert.match(journal, new RegExp(`src="/blog/media/${id}"`));
  assert.match(journal, /Private preview/);
  const fashion = renderToStaticMarkup(await CmsPreview({ view: "project-preview", query: { id, collection: "fashion-projects" } }));
  assert.match(fashion, /site-project-preview--fashion/);
  assert.match(fashion, new RegExp(`/blog/media/${secondId}`));
  assert.doesNotMatch(journal + fashion, /\/api\/cms\/media\/file\/|PRIVATE-STORAGE|private.invalid|sha256|storageKey/);
  assert.ok(fixture.mediaReads.every(([, scope]) => scope === "edit"));
  assert.ok(fixture.reads.every(([, scope]) => scope === "edit"));
});

test("Video landing preview uses draft copy/curation but never draft video documents", async () => {
  const fixture = host.__arnaudPublicReaders;
  fixture.edit["site-settings"] = [{ _status: "draft", videoPage: { heading: "Draft heading", intro: "Draft intro", featuredVideo: secondId, orderedVideos: [{ video: id }, { video: thirdId }] } }];
  fixture.live.videos = [post({ id, slug: "first", title: "First live film", cover: id }), post({ id: secondId, slug: "second", title: "Second live film" }), post({ id: thirdId, _status: "draft", title: secret })];
  fixture.media = [media()]; fixture.permitted.add(id);
  const html = renderToStaticMarkup(await CmsPreview({ view: "video-page-preview", query: {} }));
  assert.match(html, /Draft heading/); assert.match(html, /Draft intro/);
  assert.ok(html.indexOf("Second live film") < html.indexOf("First live film"));
  assert.match(html, new RegExp(`/blog/media/${id}`));
  assert.doesNotMatch(html, /PRIVATE-STORAGE|\/api\/cms\/media\/file\//);
  assert.deepEqual(fixture.reads.map(([kind, scope]) => [kind, scope]), [["site-settings", "edit"], ["videos", "live"]]);
});

test("previews reject malformed or multi-valued IDs/collections before reading private documents", async () => {
  const fixture = host.__arnaudPublicReaders;
  for (const query of [{ id: "../private" }, { id: [id] }, { id, collection: "posts" }, { id, collection: ["videos"] }]) {
    await assert.rejects(CmsPreview({ view: "project-preview", query }), /not found/);
  }
  assert.deepEqual(fixture.reads, []);
  fixture.expansion = false;
  await assert.rejects(CmsPreview({ view: "video-page-preview", query: {} }), /not found/);
});

test("rich text preserves supported blocks, alignment, formatting and rejects HTML/URL injection", () => {
  const rendered = body([
    { type: "heading", tag: "h2", format: "center", indent: 1, children: [{ type: "text", version: 1, text: "<script>safe text</script>" }] },
    { type: "quote", children: [{ type: "paragraph", version: 1, children: [{ type: "text", version: 1, text: "Quote", format: 124 }] }] },
    { type: "list", listType: "number", children: [{ type: "listitem", version: 1, value: 2, children: [{ type: "text", version: 1, text: "List item" }] }] },
    { type: "list", listType: "check", children: [{ type: "listitem", version: 1, checked: true, children: [{ type: "text", version: 1, text: "Checked item" }] }] },
    { type: "paragraph", children: [] }, { type: "horizontalrule" }, { type: "linebreak" }, { type: "tab", text: "\t" },
    { type: "heading", tag: "script", children: [{ type: "text", version: 1, text: "Unknown heading" }] },
    { type: "upload", relationTo: "media", value: { ...media(), url: "https://private.invalid/secret" } },
    { type: "upload", relationTo: "media", value: { ...media(), url: `/blog/media/${id}` } },
  ]);
  const html = renderToStaticMarkup(<BlogContent body={rendered} />);
  assert.match(html, /<h2 style="text-align:center;padding-inline-start:40px">/);
  assert.match(html, /&lt;script&gt;safe text&lt;\/script&gt;/);
  assert.match(html, /<blockquote>/); assert.match(html, /<ol class="list-number"/);
  assert.match(html, /type="checkbox"[^>]*checked=""/);
  assert.match(html, /<p><br\/><\/p>/);
  assert.doesNotMatch(html, /<script|private.invalid|\/blog\/media\//);
  assert.match(renderToStaticMarkup(<BlogContent body={rendered} preview />), /\/blog\/media\//);
  for (const url of ["javascript:alert(1)", "java\nscript:alert(1)", "data:text/html,secret", "//private.invalid", "/\\private.invalid"]) assert.equal(safeLink(url), "#");
  for (const url of ["https://example.invalid/path", "mailto:mail@example.invalid", "/blog/entry", "#section"]) assert.equal(safeLink(url), url);
});
