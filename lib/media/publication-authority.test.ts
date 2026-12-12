import assert from "node:assert/strict";
import { test } from "node:test";
import { createPublicationAuthority } from "./publication-authority";
import { parseAdaptiveReceipt, validateAdaptivePlaylist } from "./adaptive-delivery";
import { parseAdaptivePilotInput } from "./adaptive-pilot";
import type { Payload } from "payload";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const videoId = "12345678-1234-4234-8234-123456789abc", mediaId = "22345678-1234-4234-8234-123456789abc";
function fixture() {
  const video = { id: videoId, _status: "published", videoSource: "upload" as string | null, film: mediaId, editRevision: 3 };
  const media = { id: mediaId, filename: `${mediaId}.mp4`, mimeType: "video/mp4", filesize: 1234, verified: true, sha256: "a".repeat(64), prefix: "journal-native", _objectKey: `large-originals/${mediaId}`, uploadIdentity: mediaId };
  const queries: Record<string, unknown>[] = [];
  const state = { enabled: true, publicMedia: true, withdrawDuringMetadata: false, changeRevision: false, fail: false };
  const cms = { findByID: async (query: Record<string, unknown>) => {
    queries.push(query);
    if (state.fail) throw new Error("private dependency message");
    if (query.collection === "videos") return query.overrideAccess ? { ...video } : { ...video, editRevision: undefined };
    if (query.overrideAccess) {
      if (state.withdrawDuringMetadata) video._status = "draft";
      if (state.changeRevision) video.editRevision++;
      return { ...media };
    }
    return { id: mediaId, verified: state.publicMedia };
  } } as unknown as Pick<Payload, "findByID">;
  const authority = createPublicationAuthority({ cms, enabled: () => state.enabled });
  return { video, media, state, queries, cms, authority, read: () => authority.readCurrentPublication({ videoId, mediaId, signal: new AbortController().signal }) };
}

test("operator bridge uses actual validators and fresh public main/media gates before protected metadata and final revision recheck", async () => {
  const f = fixture(), started = Date.now(), value = await f.read();
  assert.ok(value);
  assert.equal(f.authority.parseAdaptiveReceipt, parseAdaptiveReceipt);
  assert.equal(f.authority.validateAdaptivePlaylist, validateAdaptivePlaylist);
  assert.deepEqual(parseAdaptivePilotInput(value), value);
  assert.ok(Date.parse(value.snapshot.capturedAt) >= started);
  assert.equal(f.queries.length, 6);
  assert.deepEqual(f.queries.map(query => [query.collection, query.overrideAccess]), [["videos", false], ["media", false], ["videos", true], ["media", true], ["videos", false], ["videos", true]]);
  for (const query of f.queries) {
    assert.equal(query.user, null); assert.equal(query.draft, false); assert.equal(query.depth, 0);
    assert.equal(query.disableErrors, true);
    assert.equal("req" in query, false, "no inherited admin identity");
  }
  assert.equal(f.queries[3].showHiddenFields, true, "installed native object identity is hidden");
  assert.deepEqual(f.queries[2].select, { editRevision: true }, "protected project reads expose only the private revision scalar");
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
  assert.ok(f.queries.every(query => query.collection === "videos"));
});

test("anonymous Media denial and missing/invalid immutable metadata never yield authority", async () => {
  const f = fixture();
  f.state.publicMedia = false; assert.equal(await f.read(), null); assert.equal(f.queries.length, 2);
  f.state.publicMedia = true;
  const original = { ...f.media };
  for (const change of [{ verified: false }, { prefix: "foreign" }, { _objectKey: "../original" }, { sha256: "bad" }, { filesize: 9 * 1024 ** 3 }, { mimeType: "video/webm" }]) {
    Object.assign(f.media, original, change);
    assert.equal(await f.read(), null);
  }
  f.state.fail = true; assert.equal(await f.read(), null);
});

test("publication or even benign revision changes during the protected read invalidate the complete evidence", async () => {
  const f = fixture();
  f.state.withdrawDuringMetadata = true; assert.equal(await f.read(), null);
  f.state.withdrawDuringMetadata = false; f.video._status = "published"; f.state.changeRevision = true;
  assert.equal(await f.read(), null);
});

test("cancellation bounds a pending read and cannot resurrect an earlier result", async () => {
  const controller = new AbortController();
  const authority = createPublicationAuthority({ enabled: () => true, cms: { findByID: async () => {
    queueMicrotask(() => controller.abort());
    return new Promise<never>(() => {});
  } } });
  assert.equal(await authority.readCurrentPublication({ videoId, mediaId, signal: controller.signal }), null);
});

test("actual TypeScript bridge is import-inert and disabled calls/close never initialize CMS or any external dependency", async () => {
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
