import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, beforeEach, test } from "node:test";

type Raw = Record<string, unknown>;
const fixture = { enabled: true, posts: [] as Raw[], media: [] as Raw[], permitted: new Set<string>(), reads: [] as string[], batches: [] as string[][] };
const host = globalThis as typeof globalThis & { __journalProjection: typeof fixture };
host.__journalProjection = fixture;
const moduleUrl = (value: string) => `data:text/javascript,${encodeURIComponent(value)}`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/\/cms\/session(?:\.ts)?$/.test(specifier)) return { url: moduleUrl("export const cmsEnabled=()=>globalThis.__journalProjection.enabled"), shortCircuit: true };
    if (/\/cms\/store(?:\.ts)?$/.test(specifier)) return { url: moduleUrl("export const readDocuments=async(kind,scope)=>{const f=globalThis.__journalProjection;f.reads.push(scope);return structuredClone(f.posts)}"), shortCircuit: true };
    if (/\/cms\/media(?:\.ts)?$/.test(specifier)) return { url: moduleUrl("export const getMedia=async(ids,scope)=>{const f=globalThis.__journalProjection;f.reads.push(scope);f.batches.push(ids);return structuredClone(f.media.filter(row=>ids.includes(row.id)&&f.permitted.has(row.id)))}"), shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
after(() => hooks.deregister());
const { publishedJournalPosts, nextPublishedPost } = await import("./public");
beforeEach(() => {
  fixture.enabled = true; fixture.posts = []; fixture.media = []; fixture.permitted.clear(); fixture.reads = []; fixture.batches = [];
});
const post = (id: string, media: string, status = "published"): Raw => ({
  id, title: id, slug: id, _status: status, firstPublishedAt: "2026-11-07T12:00:00Z", updatedAt: "2026-11-07",
  body: { root: { type: "root", children: [{ type: "text", text: "DO-NOT-SERIALIZE-FULL-BODY" }, { type: "upload", relationTo: "media", value: media }] } },
});

test("Journal covers batch-authorize only the page's published uploads and never serialize bodies or secrets", async () => {
  fixture.posts = [post("z", "cover-z"), post("y", "cover-y"), post("x", "draft-cover", "draft")];
  fixture.media = ["cover-z", "cover-y", "draft-cover"].map(id => ({ id, verified: true, filename: `${id}.jpg`, mimeType: "image/jpeg", storageKey: "PRIVATE-KEY", url: "https://private.invalid", alt: id }));
  fixture.permitted.add("cover-z");
  const result = await publishedJournalPosts(1);
  assert.deepEqual(result.posts.map(post => post.id), ["z", "y"]);
  assert.equal(result.posts[0].cover?.url, "/api/cms/media/file/cover-z.jpg");
  assert.equal(result.posts[1].cover, null);
  assert.deepEqual(fixture.batches, [["cover-z", "cover-y"]]);
  assert.ok(fixture.reads.every(scope => scope === "live"));
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE-KEY|private.invalid|FULL-BODY|draft-cover/);
  fixture.permitted.clear();
  assert.equal((await publishedJournalPosts(1)).posts[0].cover, null);
});

test("Next entry never exposes drafts, wraps, or reads media", async () => {
  fixture.posts = [post("z", "a"), post("y", "b", "draft"), post("x", "c")];
  assert.equal((await nextPublishedPost("z"))?.id, "x");
  assert.equal(await nextPublishedPost("x"), null);
  assert.equal(await nextPublishedPost("missing"), null);
  assert.deepEqual(fixture.batches, []);
});

test("disabled Journal readers make no store calls", async () => {
  fixture.enabled = false;
  assert.deepEqual(await publishedJournalPosts(1), { posts: [], more: false });
  assert.equal(await nextPublishedPost("z"), null);
  assert.deepEqual(fixture.reads, []);
});
