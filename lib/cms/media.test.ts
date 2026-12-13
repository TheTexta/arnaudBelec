import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import { S3Client, HeadObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { MAX_MEDIA_BYTES } from "../blog/media";
import { verifyOriginal, privateMediaStorage } from "./media-storage";
import { mediaFixture, png, observed } from "./media-fixture";
import { originalKey } from "./media-core";

test("verification streams byte length, SHA-256, canonical format and image dimensions", async () => {
  const result = await verifyOriginal(Readable.from([png.subarray(0, 7), png.subarray(7)]), png.length, "original.png", "image/png");
  assert.deepEqual(result, observed);
  await assert.rejects(verifyOriginal(Readable.from([png]), png.length - 1, "original.png", "image/png"), /do not match/);
  await assert.rejects(verifyOriginal(Readable.from([png]), png.length, "original.jpg", "image/jpeg"), /do not match/);
  await assert.rejects(verifyOriginal(Readable.from([Buffer.from("<html>active</html>")]), 19, "original.png", "image/png"), /do not match/);
  await assert.rejects(verifyOriginal(Readable.from([]), 0, "empty.png", "image/png"), /between 1 byte/);
});
test("WAV aliases and Ogg Opus normalize without accepting Ogg video", async () => {
  const wav = Buffer.alloc(48);
  wav.write("RIFF", 0); wav.writeUInt32LE(40, 4); wav.write("WAVE", 8); wav.write("fmt ", 12);
  assert.equal((await verifyOriginal(Readable.from([wav]), wav.length, "audio.wav", "audio/x-wav")).mimeType, "audio/wav");
  const ogg = Buffer.concat([Buffer.from("OggS"), Buffer.alloc(24), Buffer.from("OpusHead"), Buffer.alloc(16)]);
  assert.equal((await verifyOriginal(Readable.from([ogg]), ogg.length, "audio.ogg", "audio/ogg")).mimeType, "audio/ogg");
  const video = Buffer.from(ogg); video.set([0x80, 0x74, 0x68, 0x65, 0x6f, 0x72, 0x61, 0], 28);
  await assert.rejects(verifyOriginal(Readable.from([video]), video.length, "audio.ogg", "audio/ogg"), /do not match/);
});
test("100 MiB uploads are streamed and oversized streams stop at the existing limit", async () => {
  async function* stream(size: number) {
    yield png;
    const chunk = Buffer.alloc(256 * 1024);
    for (let remaining = size - png.length; remaining > 0; remaining -= chunk.length) yield chunk.subarray(0, Math.min(chunk.length, remaining));
  }
  assert.equal((await verifyOriginal(stream(MAX_MEDIA_BYTES), MAX_MEDIA_BYTES, "large.png", "image/png")).size, MAX_MEDIA_BYTES);
  await assert.rejects(verifyOriginal(stream(MAX_MEDIA_BYTES + 1), MAX_MEDIA_BYTES, "large.png", "image/png"), /must not exceed/);
});

test("direct PUT binds conditional immutability, size, type and privacy; verification reads the exact ETag", async t => {
  const storage = privateMediaStorage({
    NODE_ENV: "test", R2_ACCOUNT_ID: "a".repeat(32), R2_ACCESS_KEY_ID: "fixture", R2_SECRET_ACCESS_KEY: "fixture",
  });
  t.after(() => storage.close?.());
  const file = { filename: "fixture.png", size: png.length, mimeType: "image/png" };
  const put = await storage.signPut("journal-native/fixture/fixture.png", file);
  const url = new URL(put.url);
  assert.equal(url.hostname, `${"a".repeat(32)}.r2.cloudflarestorage.com`);
  assert.equal(url.pathname, "/arnaudbelec-staging/journal-native/fixture/fixture.png");
  for (const header of ["if-none-match", "content-type", "content-length"]) assert.ok(url.searchParams.get("X-Amz-SignedHeaders")?.split(";").includes(header));
  assert.deepEqual(Object.keys(put.headers).sort(), ["Content-Type", "If-None-Match"]);
  assert.equal(url.searchParams.get("X-Amz-Expires"), "600");
  assert.equal(put.headers["If-None-Match"], "*");
  const commands: unknown[] = [];
  let mismatch = false;
  t.mock.method(S3Client.prototype, "send", async (command: unknown) => {
    commands.push(command);
    if (command instanceof HeadObjectCommand) return {
      ETag: '"fixture-etag"', ContentLength: mismatch ? 1 : png.length, ContentType: "image/png",
    };
    if (command instanceof GetObjectCommand) {
      assert.equal(command.input.IfMatch, '"fixture-etag"');
      assert.equal(command.input.Bucket, "arnaudbelec-staging");
      return { Body: Readable.from([png]) };
    }
    assert.fail("No mutation or deletion commands may run.");
  });
  assert.deepEqual(await storage.verify("journal-native/fixture/fixture.png", file), observed);
  mismatch = true;
  await assert.rejects(storage.verify("journal-native/fixture/fixture.png", file), /does not match/);
  assert.equal(commands.filter(command => command instanceof GetObjectCommand).length, 1);
  const get = new URL(await storage.signGet("journal-native/fixture/fixture.png"));
  assert.equal(get.searchParams.get("X-Amz-Expires"), "60");
  assert.equal(get.searchParams.get("response-cache-control"), "private, no-store");
});

test("public reads depend only on current published mediaReferences and verified rows, never history or retained fields", async t => {
  const f = await mediaFixture(t);
  const row = await f.media(), id = String(row.id);
  await f.use("posts", id, { status: "published", version: true });
  await f.use("videos", id, { status: "published", retained: "film_id" });
  await f.use("site_settings", id, { status: "published", retained: "homepage_video_image_id" });
  assert.deepEqual(await f.service.getMedia([id], "live"), []);
  const main = await f.use("posts", id, { status: "published" });
  assert.equal((await f.service.getMedia([id, id.toUpperCase(), "../bad"], "live")).length, 1);
  await f.pg.query("UPDATE arnaud_cms.posts SET _status='draft' WHERE id=$1", [main]);
  assert.deepEqual(await f.service.getMedia([id], "live"), []);
  await f.pg.query("UPDATE arnaud_cms.posts SET _status='published' WHERE id=$1", [main]);
  await f.pg.query("UPDATE arnaud_cms.media SET verified=false WHERE id=$1", [id]);
  assert.deepEqual(await f.service.getMedia([id], "live"), []);
  const edit = (await f.service.getMedia([id], "edit"))[0];
  assert.equal(edit.uploadIdentity, row.upload_identity);
  assert.equal(edit._objectKey, row._objectkey);
  assert.equal(edit.mimeType, "image/png");
  assert.equal(edit.filesize, png.length);
  assert.match(String(edit.updatedAt), /^\d{4}-/);
  assert.equal(edit.verified, false);
});
test("file and UUID redirects recheck public access immediately and allow authenticated verified preview", async t => {
  const f = await mediaFixture(t);
  const row = await f.media(), id = String(row.id), filename = String(row.filename);
  const request = new Request("http://localhost/blog/media/" + id);
  f.setEditor(null);
  assert.equal((await f.service.serveMediaFile(request, filename)).status, 404);
  assert.equal((await f.service.serveMediaById(request, id)).status, 404);
  assert.equal(f.storageCalls.length, 0);
  const main = await f.use("videos", id, { status: "published" });
  const publicFile = await f.service.serveMediaFile(request, filename);
  assert.equal((await f.service.serveMediaById(request, id)).status, 404);
  f.setEditor(id);
  for (const response of [publicFile, await f.service.serveMediaById(request, id)]) {
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("vary"), "Cookie, Authorization");
    assert.match(response.headers.get("location")!, /signed=fixture/);
  }
  f.setEditor(null);
  await f.pg.query("DELETE FROM arnaud_cms.videos_rels WHERE parent_id=$1", [main]);
  assert.equal((await f.service.serveMediaFile(request, filename)).status, 404);
  f.setEditor(id);
  assert.equal((await f.service.serveMediaFile(request, filename)).status, 307);
  await f.pg.query("UPDATE arnaud_cms.media SET verified=false WHERE id=$1", [id]);
  assert.equal((await f.service.serveMediaById(request, id)).status, 404);
  assert.equal((await f.service.serveMediaFile(request, "../private")).status, 404);
});
test("expansion-off scopes cannot grant access; unknown database failures never sign a file", async t => {
  const f = await mediaFixture(t);
  const row = await f.media(), id = String(row.id);
  await f.use("videos", id, { status: "published" });
  f.env.ARNAUD_SITE_EXPANSION_ENABLED = "false";
  f.setEditor(null);
  assert.deepEqual(await f.service.getMedia([id], "live"), []);
  assert.equal((await f.service.serveMediaById(new Request("http://localhost"), id)).status, 404);
  f.fail.add("FROM arnaud_cms.media m");
  const response = await f.service.serveMediaFile(new Request("http://localhost"), String(row.filename));
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /password/);
  assert.equal(f.storageCalls.length, 0);
});
test("native and imported large original identities retain access without the browser upload-size limit", async t => {
  const f = await mediaFixture(t);
  const id = "22345678-1234-4234-8234-123456789abc";
  const row = await f.media({ id, filename: `${id}.mp4`, mime_type: "video/mp4", filesize: 7_834_547_136,
    _objectkey: `large-originals/${id}`, upload_identity: id });
  assert.equal(originalKey(row), `journal-native/large-originals/${id}/${id}.mp4`);
  assert.equal((await f.service.serveMediaFile(new Request("http://localhost"), `${id}.mp4`)).status, 307);
  for (const changes of [{ prefix: "foreign" }, { _objectkey: "../private" }, { upload_identity: "foreign" }, { filename: "../private.mp4" }]) {
    assert.throws(() => originalKey({ ...row, ...changes }), /identity/);
  }
});

test("prepare and commit register only verified originals, bind receipts to actor/storage and converge on retries", async t => {
  const f = await mediaFixture(t);
  const response = await f.request(["prepare"], "POST", { filename: "Original.png", size: png.length, mimeType: "image/png" });
  assert.equal(response.status, 201, await response.clone().text());
  const prepared = await response.json();
  assert.equal(prepared.upload.headers["If-None-Match"], "*");
  assert.equal((await f.pg.query("SELECT * FROM arnaud_cms.media")).rows.length, 0);
  const receipt = prepared.receipt;
  f.setEditor(null);
  assert.equal((await f.request(["commit"], "POST", { receipt })).status, 403);
  f.setEditor("32345678-1234-4234-8234-123456789abc");
  assert.equal((await f.request(["commit"], "POST", { receipt })).status, 409);
  f.setEditor("12345678-1234-4234-8234-123456789abc");
  f.setScope("other-account-same-bytes");
  assert.equal((await f.request(["commit"], "POST", { receipt })).status, 409);
  f.setScope("fixture-private-storage");
  assert.equal((await f.request(["commit"], "POST", { receipt: receipt + "changed" })).status, 409);
  f.setStorageError(new Error("private-storage-diagnostic"));
  const failure = await f.request(["commit"], "POST", { receipt });
  assert.equal(failure.status, 503);
  assert.doesNotMatch(await failure.text(), /diagnostic/);
  assert.equal((await f.pg.query("SELECT * FROM arnaud_cms.media")).rows.length, 0);
  f.setStorageError(null);
  const committed = await f.request(["commit"], "POST", { receipt, alt: "Synthetic description", caption: "Synthetic caption" });
  assert.equal(committed.status, 201, await committed.clone().text());
  const doc = (await committed.json()).doc;
  assert.equal(doc.sha256, observed.sha256);
  assert.equal(doc.verified, true);
  assert.equal(doc.uploadIdentity, prepared.file.id);
  assert.equal(doc._objectKey, prepared.file.id);
  assert.equal(doc.width, 1);
  assert.equal(doc.caption, "Synthetic caption");
  assert.match(doc.url, /^\/api\/cms\/media\/file\//);
  const count = f.storageCalls.filter(call => call.action === "verify").length;
  const retry = await f.request(["commit"], "POST", { receipt, caption: "Must not overwrite the first acceptance" });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).doc.caption, "Synthetic caption");
  assert.equal(f.storageCalls.filter(call => call.action === "verify").length, count);
  assert.equal((await f.pg.query("SELECT * FROM arnaud_cms.media")).rows.length, 1);
});
test("only validated descriptive metadata can change; disabled writes do not disable existing reads", async t => {
  const f = await mediaFixture(t);
  const row = await f.media(), id = String(row.id);
  const doc = await (await f.request([id])).json();
  const update = await f.request([id], "PATCH", { alt: "New description", caption: "Caption", updatedAt: doc.updatedAt });
  assert.equal(update.status, 200);
  assert.equal((await update.json()).doc.alt, "New description");
  assert.equal((await f.request([id], "PATCH", { alt: "Stale description", updatedAt: doc.updatedAt })).status, 409);
  for (const data of [{ verified: false }, { filename: "other.png" }, { sha256: "forged" }, { filesize: 1 }, { alt: "x".repeat(501) }, { caption: 42 }]) {
    assert.equal((await f.request([id], "PATCH", data)).status, 400);
  }
  f.env.ARNAUD_BLOG_UPLOADS_ENABLED = "false";
  assert.equal((await f.request(["prepare"], "POST", { filename: "fixture.png", size: png.length, mimeType: "image/png" })).status, 503);
  assert.equal((await f.request([id])).status, 200);
  assert.equal((await f.service.serveMediaById(new Request("http://localhost"), id)).status, 307);
  assert.equal((await f.pg.query<{ sha256: string }>("SELECT sha256, verified FROM arnaud_cms.media WHERE id=$1", [id])).rows[0].sha256, row.sha256);
});
test("library filters are bounded and parameterized; client-supplied media rows cannot bypass receipts", async t => {
  const f = await mediaFixture(t);
  await f.media({ filename: "needle.png" }); await f.media({ filename: "other.png" });
  let response = await f.service.handleMedia(new Request("http://localhost/api/cms/media?q=needle&limit=1"), []);
  assert.deepEqual((await response.json()).docs.map((row: { filename: string }) => row.filename), ["needle.png"]);
  response = await f.service.handleMedia(new Request("http://localhost/api/cms/media?q=%27%3BDROP%20TABLE&limit=9000"), []);
  assert.equal((await response.json()).limit, 100);
  assert.equal((await f.pg.query("SELECT * FROM arnaud_cms.media")).rows.length, 2);
  assert.equal((await f.request([], "POST", { verified: true, sha256: "a".repeat(64) })).status, 400);
  assert.equal((await f.request(["prepare"], "POST", { filename: "script.svg", size: 1, mimeType: "image/svg+xml" })).status, 400);
  assert.equal((await f.request(["prepare"], "POST", { filename: "oversized.mp4", size: MAX_MEDIA_BYTES + 1, mimeType: "video/mp4" })).status, 400);
});
