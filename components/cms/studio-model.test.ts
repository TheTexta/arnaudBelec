import assert from "node:assert/strict";
import { test } from "node:test";
import { editable, editorPath, fingerprint, previewPath, reconcileSave, studioRoute } from "./studio-model";

test("legacy collection, create, global and version paths map to the custom editor without bypassing expansion gates", () => {
  assert.deepEqual(studioRoute([], false), { view: "overview" });
  assert.deepEqual(studioRoute(["collections", "posts", "create"], false), { view: "editor", kind: "posts", id: undefined, history: false });
  assert.deepEqual(studioRoute(["collections", "posts", "post-id", "versions", "version-id"], false), { view: "editor", kind: "posts", id: "post-id", history: true, versionId: "version-id" });
  assert.deepEqual(studioRoute(["globals", "site-settings", "versions", "version-id"], true), { view: "editor", kind: "site-settings", id: "site-settings", history: true, versionId: "version-id" });
  assert.deepEqual(studioRoute(["collections", "videos"], false), { view: "missing" });
  assert.deepEqual(studioRoute(["globals", "site-settings"], false), { view: "missing" });
  assert.deepEqual(studioRoute(["collections", "media", "media-id"], false), { view: "media", id: "media-id" });
  assert.equal(editorPath("posts", "a/b"), "/cms/collections/posts/a%2Fb");
  assert.equal(previewPath("posts", "a b"), "/cms/preview?id=a%20b");
  assert.equal(previewPath("videos", "v"), "/cms/project-preview?collection=videos&id=v");
  assert.equal(previewPath("site-settings", "site-settings"), "/cms/video-page-preview");
});

test("saved metadata never leaks into authored command data and cannot dirty a form", () => {
  const data = { id: "p", title: "Title", body: null, editRevision: 7, isLive: true, _status: "published", versionId: "v", mediaReferences: ["private"] };
  assert.deepEqual(editable("posts", data), { title: "Title", body: null });
  assert.equal(fingerprint("posts", data), fingerprint("posts", { ...data, editRevision: 8, isLive: false }));
  assert.deepEqual(editable("site-settings", { homepage: { video: { image: "m" } }, videoPage: { orderedVideos: [{ video: "v" }] }, editRevision: 3 }),
    { homepage: { video: { image: "m" } }, videoPage: { orderedVideos: [{ video: "v" }] } });
});

test("an in-flight autosave keeps newer typing while adopting the server revision and normalised fields", () => {
  const submitted = { title: "Before", slug: "", body: { root: { children: [] } }, editRevision: 1 };
  const current = { ...submitted, title: "Typed while saving" };
  const received = { ...submitted, id: "post", slug: "post-generated", editRevision: 2, isLive: false, _status: "draft" };
  const merged = reconcileSave("posts", submitted, current, received);
  assert.equal(merged.title, current.title);
  assert.equal(merged.slug, "post-generated");
  assert.equal(merged.editRevision, 2);
  assert.notEqual(fingerprint("posts", merged), fingerprint("posts", received));
});
