import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import type { PayloadRequest } from "payload";
import { getMediaUsage, mediaUsageEndpoint, MEDIA_USAGE_LIMIT } from "./media-usage";
import { Media } from "./media";

const id = "12345678-1234-4234-8234-123456789abc";
const parent = "22345678-1234-4234-8234-123456789abc";
const versionId = "42345678-1234-4234-8234-123456789abc";
const userId = "32345678-1234-4234-8234-123456789abc";
type Raw = Record<string, unknown>;
type Page = { docs: Raw[]; hasNextPage: boolean; totalDocs?: number };
const page = (docs: Raw[] = []): Page => ({ docs, hasNextPage: false, totalDocs: docs.length });

function fixture(t: TestContext) {
  const previous = { ...process.env };
  Object.assign(process.env, { ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", SUPABASE_ADMIN_USER_IDS: userId });
  t.after(() => { process.env = previous; });
  const main: Record<string, Page> = { posts: page(), videos: page(), "fashion-projects": page() };
  const versions: Record<string, Page> = { posts: page(), videos: page(), "fashion-projects": page(), "site-settings": page() };
  let settings: Raw = {};
  const calls: { operation: string; options: Raw }[] = [];
  const permissions = () => ({ read: (): boolean | Raw => true, readVersions: (): boolean | Raw => true });
  const access = { posts: permissions(), videos: permissions(), "fashion-projects": permissions(), "site-settings": permissions() };
  const failures = new Set<string>();
  let verified = true, mediaExists = true;
  const req = {
    user: { id: userId, collection: "cms-users", _strategy: "supabase" }, routeParams: { id },
    payload: {
      config: { globals: [{ slug: "site-settings", access: access["site-settings"] }] },
      collections: Object.fromEntries(Object.entries(access).map(([slug, rules]) => [slug, { config: { access: rules } }])),
      findByID: async (options: Raw) => {
        calls.push({ operation: "media", options });
        if (failures.has("media")) throw new Error("private-db-password-and-source-key");
        return mediaExists ? { id, verified, sha256: "private-hash", uploadIdentity: "private-key" } : null;
      },
      find: async (options: Raw) => { calls.push({ operation: "main", options }); if (failures.has(`${options.collection}:main`)) throw new Error("private-main-diagnostic"); return main[String(options.collection)]; },
      findVersions: async (options: Raw) => { calls.push({ operation: "versions", options }); if (failures.has(`${options.collection}:versions`)) throw new Error("private-version-diagnostic"); return versions[String(options.collection)]; },
      findGlobal: async (options: Raw) => { calls.push({ operation: "main", options }); if (failures.has("site-settings:main")) throw new Error("private-settings-diagnostic"); return settings; },
      findGlobalVersions: async (options: Raw) => { calls.push({ operation: "versions", options }); if (failures.has("site-settings:versions")) throw new Error("private-history-diagnostic"); return versions["site-settings"]; },
    },
  } as unknown as PayloadRequest;
  return { req, main, versions, calls, access, failures, setSettings: (value: Raw) => { settings = value; }, setVerified: (value: boolean) => { verified = value; }, setMediaExists: (value: boolean) => { mediaExists = value; } };
}

test("usage is authenticated even for publicly readable Media; foreign identities are rejected before any reads", async t => {
  const { req, calls } = fixture(t);
  for (const user of [null, { id: userId, collection: "users", _strategy: "supabase" }, { id: userId, collection: "cms-users", _strategy: "other" }, { id: parent, collection: "cms-users", _strategy: "supabase" }]) {
    req.user = user as PayloadRequest["user"];
    const response = await mediaUsageEndpoint(req);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("vary"), "Cookie, Authorization");
  }
  assert.equal(calls.length, 0);
});

test("bad/absent Media IDs and missing records fail closed without scanning relationships", async t => {
  const f = fixture(t);
  for (const value of [null, "../media", "https://private.invalid", [id]]) {
    await assert.rejects(getMediaUsage(f.req, value), /Select a Media/);
  }
  assert.equal(f.calls.length, 0);
  f.setMediaExists(false);
  await assert.rejects(getMediaUsage(f.req, id), /not found/);
  assert.equal(f.calls.length, 1);
});

test("hidden-index queries require unrestricted read or readVersions for that exact scope", async t => {
  const f = fixture(t);
  f.access.posts.read = () => ({ _status: { equals: "published" } });
  f.access.videos.readVersions = () => false;
  f.access["site-settings"].readVersions = () => { throw new Error("restricted"); };
  const report = await getMediaUsage(f.req, id);
  assert.equal(report.visibility, "unknown");
  assert.deepEqual(report.coverage.filter(item => item.state === "unavailable").map(item => `${item.source}:${item.area}`),
    ["posts:main", "videos:versions", "site-settings:versions"]);
  assert.equal(f.calls.length, 6);
  assert.ok(!f.calls.some(({ operation, options }) => operation === "main" && options.collection === "posts" ||
    operation === "versions" && (options.collection === "videos" || options.slug === "site-settings")));
});

test("published grants, latest drafts and history remain separate, using bounded access-checked projections", async t => {
  const f = fixture(t);
  f.main.posts = page([{ id: parent, title: "Live writing", _status: "published", mediaReferences: [id], body: "must-not-serialize", sha256: "private" }]);
  f.versions.posts = page([
    { id: versionId, parent: { id: parent }, latest: true, version: { title: "Private autosave", _status: "draft", mediaReferences: [id] } },
    { id: parent, parent, latest: false, version: { title: "Retained older writing", _status: "published", mediaReferences: [id] } },
  ]);
  const result = await getMediaUsage(f.req, id);
  assert.equal(result.visibility, "public");
  assert.equal((await getMediaUsage(f.req, id.toUpperCase())).visibility, "public");
  assert.deepEqual(result.usage.map(use => use.state).sort(), ["history", "latest-draft", "published"]);
  assert.ok(result.usage.some(use => use.href === `/cms/collections/posts/${parent}/versions/${versionId}`));
  assert.doesNotMatch(JSON.stringify(result), /must-not-serialize|private-hash|private-key|sha256/);
  assert.equal(f.calls.length, 18);
  for (const { operation, options } of f.calls) {
    assert.equal(options.overrideAccess, operation !== "media" && !(operation === "main" && options.slug));
    assert.equal(options.req, f.req);
    assert.equal(options.depth, 0);
    assert.ok(options.select);
    if (operation === "media") continue;
    assert.equal(options.showHiddenFields, true);
    if (operation === "main") assert.equal(options.draft, false);
    if (options.slug && operation === "main") continue;
    assert.equal(options.limit, MEDIA_USAGE_LIMIT);
    assert.equal(options.page, 1);
    assert.equal(options.pagination, true);
    assert.match(JSON.stringify(options.where), new RegExp(id));
    assert.doesNotMatch(JSON.stringify(options.select), /body|sha256|uploadIdentity/);
    if (operation === "versions") assert.match(JSON.stringify(options.where), /version\.mediaReferences/);
  }
});

test("draft/history-only references never make a file public; private saves do not replace main publication evidence", async t => {
  const f = fixture(t);
  f.main.videos = page([{ id: parent, title: "Unpublished video", _status: "draft", mediaReferences: [id] }]);
  f.versions.posts = page([{ id: versionId, parent, latest: false, version: { _status: "published", mediaReferences: [id] } }]);
  assert.equal((await getMediaUsage(f.req, id)).visibility, "private");
  f.main.posts = page([{ id: parent, _status: "published", mediaReferences: [id] }]);
  f.versions.posts = page([{ id: versionId, parent, latest: true, version: { _status: "draft", mediaReferences: [] } }]);
  assert.equal((await getMediaUsage(f.req, id)).visibility, "public");
  f.main.posts.docs[0]._status = "draft";
  assert.equal((await getMediaUsage(f.req, id)).visibility, "private");
});

test("inactive retained uploaded films and homepage selections are reported without inventing public grants", async t => {
  const f = fixture(t);
  f.main.videos = page([{ id: parent, title: "YouTube selection", _status: "published", videoSource: "youtube", film: id, mediaReferences: [] }]);
  f.setSettings({ _status: "published", mediaReferences: [], homepage: { video: { source: "none", image: id } } });
  const result = await getMediaUsage(f.req, id);
  assert.equal(result.visibility, "private");
  assert.equal(result.usage.length, 2);
  assert.ok(result.usage.every(use => use.retainedOnly));
  const videoQuery = f.calls.find(call => call.operation === "main" && call.options.collection === "videos")!;
  assert.match(JSON.stringify(videoQuery.options.where), /"film"/);
});

test("settings main, latest draft and older history are covered without a project curation grant", async t => {
  const f = fixture(t);
  f.setSettings({ _status: "published", ambientAudio: id, mediaReferences: [id], videoPage: { featuredVideo: id } });
  f.versions["site-settings"] = page([{ id: versionId, latest: true, version: { _status: "draft", ambientAudio: id, mediaReferences: [id] } }]);
  const result = await getMediaUsage(f.req, id);
  assert.equal(result.visibility, "public");
  assert.equal(result.usage.length, 2);
  assert.ok(result.usage.every(use => use.href.startsWith("/cms/globals/site-settings")));
  f.setSettings({ _status: "published", mediaReferences: [], videoPage: { featuredVideo: id } });
  assert.equal((await getMediaUsage(f.req, id)).visibility, "private");
});

test("limited or failed main checks mean unknown visibility, while history limitations do not remove a known grant/denial", async t => {
  const f = fixture(t);
  f.main.posts = page([{ id: parent, _status: "published" }]);
  const missingIndex = await getMediaUsage(f.req, id);
  assert.equal(missingIndex.visibility, "unknown");
  assert.ok(missingIndex.coverage.some(item => item.source === "posts" && item.area === "main" && item.state === "unavailable"));
  f.main.posts = { docs: [], hasNextPage: true, totalDocs: 50 };
  assert.equal((await getMediaUsage(f.req, id)).visibility, "unknown");
  f.main.posts = page();
  f.failures.add("videos:main");
  let result = await getMediaUsage(f.req, id);
  assert.equal(result.visibility, "unknown");
  assert.ok(result.coverage.some(check => check.source === "videos" && check.area === "main" && check.state === "unavailable"));
  assert.doesNotMatch(JSON.stringify(result), /private-main-diagnostic/);
  f.main.posts = page([{ id: parent, _status: "published", mediaReferences: [id] }]);
  assert.equal((await getMediaUsage(f.req, id)).visibility, "public");
  f.failures.clear(); f.main.posts = page();
  f.versions.posts = { docs: [], hasNextPage: true, totalDocs: 50 };
  f.failures.add("site-settings:versions");
  result = await getMediaUsage(f.req, id);
  assert.equal(result.visibility, "private");
  assert.ok(result.coverage.some(check => check.state === "limited"));
});

test("unverified originals remain private, and disabled sections are explicitly unscanned", async t => {
  const f = fixture(t);
  f.main.posts = page([{ id: parent, _status: "published", mediaReferences: [id] }]);
  f.setVerified(false);
  assert.equal((await getMediaUsage(f.req, id)).visibility, "private");
  f.setVerified(true); f.main.posts = page();
  process.env.ARNAUD_SITE_EXPANSION_ENABLED = "false";
  f.calls.length = 0;
  const result = await getMediaUsage(f.req, id);
  assert.equal(result.visibility, "private");
  assert.equal(f.calls.length, 3);
  assert.equal(result.coverage.filter(check => check.state === "disabled").length, 6);
});

test("reports cap returned rows even for a malformed oversized provider result and never expose raw failures", async t => {
  const f = fixture(t);
  f.main.posts = page(Array.from({ length: 30 }, () => ({ id: parent, _status: "draft", mediaReferences: [id] })));
  const result = await getMediaUsage(f.req, id);
  assert.equal(result.usage.length, 25);
  assert.equal(result.visibility, "unknown");
  f.failures.add("media");
  const response = await mediaUsageEndpoint(f.req);
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /private-db|password|source-key/);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("Media uses a schema-free UI field, supported component paths and an explicit on-demand list column", async () => {
  const field = Media.fields.find(field => "name" in field && field.name === "usage");
  assert.equal(field?.type, "ui");
  assert.ok(Media.admin?.defaultColumns?.includes("usage"));
  assert.ok(Array.isArray(Media.endpoints));
  assert.equal(Media.endpoints[0].path, "/:id/usage");
  assert.equal(Media.endpoints[0].method, "get");
  const map = await readFile(new URL("../../app/(payload)/cms/importMap.ts", import.meta.url), "utf8");
  for (const path of ["/components/cms/MediaUsage#MediaUsageField", "/components/cms/MediaUsage#MediaUsageCell"]) assert.ok(map.includes(path));
});
