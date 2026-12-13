import assert from "node:assert/strict";
import { test } from "node:test";
import { createPublicationAuthority } from "./publication-authority";
import { parseAdaptiveReceipt, validateAdaptivePlaylist } from "./adaptive-delivery";
import { parseAdaptivePilotInput } from "./adaptive-pilot";
import type { AdaptiveDatabase } from "./adaptive-publication";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const videoId = "12345678-1234-4234-8234-123456789abc", mediaId = "22345678-1234-4234-8234-123456789abc";
function fixture() {
  const video = { id: videoId, _status: "published", videoSource: "upload" as string | null, film: mediaId, editRevision: "3", referenced: true, filmVerified: true };
  const media = { id: mediaId, filename: `${mediaId}.mp4`, mimeType: "video/mp4", filesize: "1234", verified: true, sha256: "a".repeat(64), prefix: "journal-native", _objectKey: `large-originals/${mediaId}`, uploadIdentity: mediaId };
  const queries: { text: string; values: string[]; query_timeout: number }[] = [];
  const state = { enabled: true, withdrawDuringMetadata: false, changeRevision: false, removeReference: false, unverify: false, disableDuringMetadata: false, fail: false };
  const database = { query: async (query: typeof queries[number]) => {
    queries.push(query);
    if (state.fail) throw new Error("private dependency message");
    if (query.text.includes("FROM arnaud_cms.videos v")) return { rows: [{ ...video }] };
    if (state.withdrawDuringMetadata) video._status = "draft";
    if (state.changeRevision) video.editRevision = "4";
    if (state.removeReference) video.referenced = false;
    if (state.unverify) video.filmVerified = false;
    if (state.disableDuringMetadata) state.enabled = false;
    return { rows: [{ ...media }] };
  } } as unknown as AdaptiveDatabase;
  const authority = createPublicationAuthority({ database, enabled: () => state.enabled });
  return { video, media, state, queries, database, authority, read: () => authority.readCurrentPublication({ videoId, mediaId, signal: new AbortController().signal }) };
}

test("operator bridge uses actual validators and fresh published-main/reference/verification gates before protected metadata and final revision recheck", async () => {
  const f = fixture(), started = Date.now(), value = await f.read();
  assert.ok(value);
  assert.equal(f.authority.parseAdaptiveReceipt, parseAdaptiveReceipt);
  assert.equal(f.authority.validateAdaptivePlaylist, validateAdaptivePlaylist);
  assert.deepEqual(parseAdaptivePilotInput(value), value);
  assert.ok(Date.parse(value.snapshot.capturedAt) >= started);
  assert.equal(value.snapshot.video.editRevision, 3);
  assert.equal(value.snapshot.media.filesize, 1234);
  assert.equal(f.queries.length, 3);
  assert.match(f.queries[0].text, /r\.path = 'mediaReferences'/);
  assert.match(f.queries[0].text, /m\.verified = true/);
  assert.equal(f.queries[0].text, f.queries[2].text);
  for (const [index, query] of f.queries.entries()) {
    assert.deepEqual(query.values, [index === 1 ? mediaId : videoId]);
    assert.equal(query.query_timeout, 15_000);
    assert.doesNotMatch(query.text, /\b(?:UPDATE|INSERT|DELETE|_videos_v)\b/);
  }
  f.video.videoSource = null;
  assert.equal((await f.read())?.snapshot.video.videoSource, null);
  assert.notEqual(value, await f.read(), "no cached evidence");
});

test("disabled, aborted, malformed, draft and inactive sources return no authority without protected reads", async () => {
  const f = fixture();
  f.state.enabled = false; assert.equal(await f.read(), null); assert.equal(f.queries.length, 0);
  f.state.enabled = true;
  assert.equal(await f.authority.readCurrentPublication({ videoId: "../private", mediaId }), null);
  assert.equal(await f.authority.readCurrentPublication({ videoId, mediaId, signal: AbortSignal.abort() }), null);
  assert.equal(f.queries.length, 0);
  for (const source of ["youtube", "none", "foreign"]) { f.video.videoSource = source; assert.equal(await f.read(), null); }
  f.video.videoSource = "upload"; f.video._status = "draft"; assert.equal(await f.read(), null);
  assert.ok(f.queries.every(query => query.text.includes("FROM arnaud_cms.videos v")));
});

test("missing saved reference, unverified film and invalid immutable metadata never yield authority", async () => {
  for (const change of [{ referenced: false }, { filmVerified: false }]) {
    const f = fixture(); Object.assign(f.video, change);
    assert.equal(await f.read(), null); assert.equal(f.queries.length, 1);
  }
  const f = fixture(), original = { ...f.media };
  for (const change of [{ verified: false }, { prefix: "foreign" }, { _objectKey: "../original" }, { sha256: "bad" }, { filesize: String(9 * 1024 ** 3) }, { mimeType: "video/webm" }]) {
    Object.assign(f.media, original, change);
    assert.equal(await f.read(), null);
  }
  for (const editRevision of ["3.5", "-1", "9007199254740993", "NaN"]) {
    f.video.editRevision = editRevision;
    assert.equal(await f.read(), null);
  }
  f.state.fail = true; assert.equal(await f.read(), null);
});

test("publication, references, verified state, flags or even benign revisions changing during metadata reads invalidate evidence", async () => {
  for (const key of ["withdrawDuringMetadata", "changeRevision", "removeReference", "unverify", "disableDuringMetadata"] as const) {
    const f = fixture(); f.state[key] = true;
    assert.equal(await f.read(), null, key);
  }
});

test("cancellation bounds a pending read and cannot resurrect an earlier result", async () => {
  const controller = new AbortController();
  const authority = createPublicationAuthority({ enabled: () => true, database: { query: async () => {
    queueMicrotask(() => controller.abort());
    return new Promise<never>(() => {});
  } } as unknown as AdaptiveDatabase });
  assert.equal(await authority.readCurrentPublication({ videoId, mediaId, signal: controller.signal }), null);
});

test("actual TypeScript bridge is import-inert and disabled calls/close never initialize Postgres or any external dependency", async () => {
  const env = { ...process.env }, fetch = globalThis.fetch;
  try {
    process.env.ARNAUD_CMS_ENABLED = "false";
    process.env.ARNAUD_SITE_EXPANSION_ENABLED = "false";
    globalThis.fetch = async () => { throw new Error("Network forbidden."); };
    const bridge = await import("../../scripts/cms/arnaud-publication-bridge");
    assert.equal(bridge.parseAdaptiveReceipt, parseAdaptiveReceipt);
    assert.equal(bridge.validateAdaptivePlaylist, validateAdaptivePlaylist);
    assert.equal(await bridge.readCurrentPublication({ videoId, mediaId }), null);
    await bridge.close();
  } finally { process.env = env; globalThis.fetch = fetch; }
});

test("optional actual infrastructure approval validator accepts app reader's synthetic exact contract without processing", async t => {
  const path = process.env.ARNAUD_INFRA_ADAPTER;
  if (!path) { t.skip("Set ARNAUD_INFRA_ADAPTER to the reviewed local existing-source script; nothing is installed."); return; }
  const adapter = await import(pathToFileURL(path).href);
  const f = fixture(), selection = await f.read();
  assert.ok(selection);
  const encoderSha256 = await adapter.encoderFingerprint();
  const now = Date.now();
  const approval = {
    version: 1, site: "arnaudbelec", authorization: "private-derivatives-only",
    actor: "synthetic-test-only", rightsReference: "synthetic-contract-not-real-film", executionLocation: "local-test",
    approvedAt: new Date(now).toISOString(), expiresAt: new Date(now + 3600_000).toISOString(),
    encoderSha256, selection,
  };
  const bytes = Buffer.from(`${JSON.stringify(approval)}\n`);
  const pin = createHash("sha256").update(bytes).digest("hex");
  assert.deepEqual(adapter.validateApproval(approval, pin, bytes, encoderSha256, now), approval);
  await assert.rejects(adapter.runExistingSource({ enabled: false }), /disabled/);
});
