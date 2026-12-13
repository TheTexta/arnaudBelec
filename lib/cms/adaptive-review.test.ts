import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { adaptiveReview, readAdaptiveReview } from "./adaptive-review";
import { parseAdaptivePilotInput } from "../media/adaptive-pilot";
import type { AdaptiveDatabase } from "../media/adaptive-publication";

const id = "12345678-1234-4234-8234-123456789abc", film = "22345678-1234-4234-8234-123456789abc", other = "32345678-1234-4234-8234-123456789abc";
function fixture(t: TestContext) {
  const env = { ...process.env }, fetch = globalThis.fetch;
  Object.assign(process.env, { ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true" });
  globalThis.fetch = async () => { throw new Error("No master, signing, Auth or external request is permitted in metadata review."); };
  t.after(() => { process.env = env; globalThis.fetch = fetch; });
  const video = { id, _status: "published", videoSource: "upload" as string | null, film, editRevision: "3", referenced: true, filmVerified: true };
  const media = { id: film, filename: `${film}.mp4`, mimeType: "video/mp4", filesize: "1234", verified: true, sha256: "a".repeat(64), prefix: "journal-native", _objectKey: `large-originals/${film}`, uploadIdentity: film };
  const calls: { text: string; values: string[] }[] = [];
  const database = { query: async (options: typeof calls[number]) => {
    calls.push(options); return { rows: [options.text.includes("FROM arnaud_cms.videos v") ? { ...video } : { ...media }] };
  } } as unknown as AdaptiveDatabase;
  return { database, calls, video, media, review: () => readAdaptiveReview(database, id) };
}

test("metadata-only review returns the exact existing operator snapshot, not processing approval", async t => {
  const f = fixture(t), result = await f.review();
  assert.equal(result.eligibleForMetadataReview, true);
  assert.equal(result.eligibleForDerivativeReview, false);
  assert.equal(result.runtimeEnabled, false); assert.equal(result.publicationAuthorized, false);
  assert.deepEqual(parseAdaptivePilotInput(result.evidence), result.evidence);
  assert.equal(result.evidence?.snapshot.media._objectKey, `large-originals/${film}`);
  assert.equal(f.calls.length, 3);
  assert.deepEqual(f.calls.map(call => call.values), [[id], [film], [id]]);
  assert.equal(f.calls[0].text, f.calls[2].text);
  assert.doesNotMatch(JSON.stringify(result), /https:|signed|master\.m3u8|access_token/);
  f.video.videoSource = null;
  assert.equal((await f.review()).eligibleForMetadataReview, true, "legacy blank upload is eligible");
  f.media._objectKey = other; f.media.uploadIdentity = other;
  assert.equal((await f.review()).eligibleForMetadataReview, true, "native uploader layout also works");
});

test("disabled and malformed selections stop before metadata reads or pool configuration", async t => {
  const f = fixture(t);
  process.env.ARNAUD_CMS_ENABLED = "false";
  await assert.rejects(f.review(), /not enabled/);
  await assert.rejects(adaptiveReview(id), /not enabled/);
  process.env.ARNAUD_CMS_ENABLED = "true";
  await assert.rejects(readAdaptiveReview(f.database, "../film"), /saved Video/);
  await assert.rejects(adaptiveReview("../film"), /saved Video/);
  assert.equal(f.calls.length, 0);
});

test("drafts, YouTube, none and unreferenced/unverified retained films never read original metadata", async t => {
  const f = fixture(t);
  for (const status of ["draft", "published"]) for (const source of ["youtube", "none"]) {
    f.video._status = status; f.video.videoSource = source;
    const result = await f.review();
    assert.equal(result.eligibleForMetadataReview, false); assert.equal(result.evidence, null);
  }
  f.video.videoSource = "upload";
  for (const change of [{ referenced: false, filmVerified: true }, { referenced: true, filmVerified: false }]) {
    Object.assign(f.video, change);
    assert.equal((await f.review()).eligibleForMetadataReview, false);
  }
  assert.ok(f.calls.every(call => call.text.includes("FROM arnaud_cms.videos v")));
});

test("unverified/non-MP4/oversized/foreign-layout evidence denies without exposing raw keys; failures are sanitized", async t => {
  const f = fixture(t), original = { ...f.media };
  for (const change of [{ verified: false }, { mimeType: "video/webm" }, { filesize: String(9 * 1024 ** 3) }, { sha256: "bad" }, { prefix: "foreign" }, { _objectKey: "https://private.invalid/secret" }]) {
    Object.assign(f.media, original, change);
    const report = await f.review();
    assert.equal(report.eligibleForMetadataReview, false); assert.equal(report.evidence, null);
    assert.doesNotMatch(JSON.stringify(report), /https:\/\/private|secret|large-originals/);
  }
  const failed = { query: async () => { throw new Error("private credentials and paths"); } } as unknown as AdaptiveDatabase;
  await assert.rejects(readAdaptiveReview(failed, id), error => {
    assert.doesNotMatch((error as Error).message, /credentials|paths/);
    return true;
  });
});

test("publication or revision change after the metadata read invalidates review evidence", async t => {
  const f = fixture(t);
  const database = { query: async (options: { text: string }) => {
    if (!options.text.includes("FROM arnaud_cms.videos v")) f.video.editRevision = "4";
    return { rows: [options.text.includes("FROM arnaud_cms.videos v") ? { ...f.video } : f.media] };
  } } as unknown as AdaptiveDatabase;
  const report = await readAdaptiveReview(database, id);
  assert.equal(report.eligibleForMetadataReview, false);
  assert.equal(report.evidence, null);
});
