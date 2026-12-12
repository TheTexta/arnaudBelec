import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { PayloadRequest } from "payload";
import { adaptiveReviewEndpoint, getAdaptiveReview } from "./adaptive-review";
import { parseAdaptivePilotInput } from "../media/adaptive-pilot";

const id = "12345678-1234-4234-8234-123456789abc", film = "22345678-1234-4234-8234-123456789abc", actor = "32345678-1234-4234-8234-123456789abc";
function fixture(t: TestContext) {
  const env = { ...process.env }, fetch = globalThis.fetch;
  Object.assign(process.env, { ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", SUPABASE_ADMIN_USER_IDS: actor });
  delete process.env.CMS_ACCESS_MODE;
  globalThis.fetch = async () => { throw new Error("No master, signing, Auth or external request is permitted in metadata review."); };
  t.after(() => { process.env = env; globalThis.fetch = fetch; });
  const video = { id, _status: "published", videoSource: "upload" as string | null, film, editRevision: 3 };
  const media = { id: film, filename: `${film}.mp4`, mimeType: "video/mp4", filesize: 1234, verified: true, sha256: "a".repeat(64), prefix: "journal-native", _objectKey: `large-originals/${film}`, uploadIdentity: film };
  const calls: Record<string, unknown>[] = [];
  const req = { user: { id: actor, collection: "cms-users", _strategy: "supabase" }, routeParams: { id }, payload: {
    findByID: async (options: Record<string, unknown>) => { calls.push(options); return options.collection === "videos" ? video : media; },
  } } as unknown as PayloadRequest;
  return { req, calls, video, media };
}

test("metadata-only review returns the exact existing operator snapshot, not processing approval", async t => {
  const f = fixture(t);
  const result = await getAdaptiveReview(f.req, id);
  assert.equal(result.eligibleForMetadataReview, true);
  assert.equal(result.eligibleForDerivativeReview, false);
  assert.equal(result.runtimeEnabled, false); assert.equal(result.publicationAuthorized, false);
  assert.deepEqual(parseAdaptivePilotInput(result.evidence), result.evidence);
  assert.equal(result.evidence?.snapshot.media._objectKey, `large-originals/${film}`);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].draft, false);
  for (const call of f.calls) { assert.equal(call.overrideAccess, false); assert.equal(call.depth, 0); assert.equal(call.req, f.req); }
  assert.equal(f.calls[1].showHiddenFields, true);
  assert.doesNotMatch(JSON.stringify(result), /https:|signed|master\.m3u8|access_token/);
  f.video.videoSource = null;
  assert.equal((await getAdaptiveReview(f.req, id)).eligibleForMetadataReview, true, "legacy blank upload is eligible");
  f.media._objectKey = actor; f.media.uploadIdentity = actor;
  assert.equal((await getAdaptiveReview(f.req, id)).eligibleForMetadataReview, true, "native uploader layout also works");
});

test("anonymous, foreign and malformed requests stop before metadata reads; all endpoint results are private", async t => {
  const f = fixture(t);
  for (const user of [null, { id: film, collection: "cms-users", _strategy: "supabase" }]) {
    f.req.user = user as PayloadRequest["user"];
    const response = await adaptiveReviewEndpoint(f.req);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  assert.equal(f.calls.length, 0);
});

test("drafts, YouTube and none never read retained film metadata", async t => {
  const f = fixture(t);
  for (const status of ["draft", "published"]) for (const source of ["youtube", "none"]) {
    f.video._status = status; f.video.videoSource = source;
    const result = await getAdaptiveReview(f.req, id);
    assert.equal(result.eligibleForMetadataReview, false); assert.equal(result.evidence, null);
  }
  assert.ok(f.calls.every(call => call.collection === "videos"));
  await assert.rejects(getAdaptiveReview(f.req, "../film"), /saved Video/);
});

test("unverified/non-MP4/oversized/foreign-layout evidence denies without exposing raw keys; failures are sanitized", async t => {
  const f = fixture(t), original = { ...f.media };
  for (const change of [{ verified: false }, { mimeType: "video/webm" }, { filesize: 9 * 1024 ** 3 }, { sha256: "bad" }, { prefix: "foreign" }, { _objectKey: "https://private.invalid/secret" }]) {
    Object.assign(f.media, original, change);
    const response = await adaptiveReviewEndpoint(f.req), report = await response.json();
    assert.equal(report.eligibleForMetadataReview, false); assert.equal(report.evidence, null);
    assert.doesNotMatch(JSON.stringify(report), /https:\/\/private|secret|large-originals/);
  }
  f.req.payload.findByID = async () => { throw new Error("private credentials and paths"); };
  const response = await adaptiveReviewEndpoint(f.req);
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /credentials|paths/);
});
