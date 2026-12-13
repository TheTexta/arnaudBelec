import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mediaDeleteUnused, mediaDeletionReview } from "./media-deletion";
import { originalBlockers, type ManagedOriginal } from "./media-deletion-core";
import { mediaFixture } from "./media-fixture";

test("file removal is unavailable regardless of the retained legacy feature flag", async t => {
  const previous = process.env.ARNAUD_MEDIA_DELETION_ENABLED;
  t.after(() => { if (previous === undefined) delete process.env.ARNAUD_MEDIA_DELETION_ENABLED; else process.env.ARNAUD_MEDIA_DELETION_ENABLED = previous; });
  process.env.ARNAUD_MEDIA_DELETION_ENABLED = "true";
  const review = mediaDeletionReview();
  assert.deepEqual(await review.json(), { eligible: false, filename: "", blockers: ["File deletion is disabled."], plan: null });
  assert.equal(mediaDeleteUnused().status, 403);
  const f = await mediaFixture(t);
  const row = await f.media(), id = String(row.id);
  for (const [path, method] of [[[id], "DELETE"], [[id, "delete-unused"], "POST"], [[], "DELETE"]] as const) {
    assert.equal((await f.request([...path], method, method === "POST" ? { confirm: true } : undefined)).status, 403);
  }
  assert.equal(f.calls.length, 0);
  assert.equal(f.storageCalls.length, 0);
  assert.equal((await f.pg.query("SELECT id FROM arnaud_cms.media")).rows.length, 1);
});
test("retained independent operator evidence primitives still reject unknown or imported ownership", () => {
  const media: ManagedOriginal = { id: randomUUID(), filename: "synthetic.png", prefix: "journal-native", objectKey: randomUUID(), uploadIdentity: "",
    verified: true, sha256: "a".repeat(64), bytes: 32, mime: "image/png", createdAt: new Date(Date.now() - 9 * 3600_000).toISOString(), fingerprint: "synthetic" };
  media.uploadIdentity = media.objectKey;
  assert.deepEqual(originalBlockers(media), []);
  for (const changes of [{ verified: false }, { sha256: "forged" }, { createdAt: new Date().toISOString() }, { mime: "video/mp4", filename: "synthetic.mp4" },
    { objectKey: `large-originals/${media.objectKey}` }, { prefix: "uploads" }, { filename: "../synthetic.png" }, { bytes: 1024 ** 3 }]) {
    assert.ok(originalBlockers({ ...media, ...changes }).length);
  }
});
