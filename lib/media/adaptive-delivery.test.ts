import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { adaptiveConfig, adaptiveMasterUrl } from "./adaptive-config";
import { isNativeAdaptiveUrl } from "./adaptive-url";
import { ADAPTIVE_LIMITS, adaptiveAssetPolicy, createAdaptiveHandler, parseAdaptiveReceipt, type AdaptiveReceipt, type AdaptiveSource } from "./adaptive-delivery";

const videoId = "12345678-1234-4234-8234-123456789abc";
const mediaId = "22345678-1234-4234-8234-123456789abc";
const generation = "32345678-1234-4234-8234-123456789abc";
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function fixture() {
  const objects = new Map<string, Buffer>();
  const prefix = `adaptive/${mediaId}/${generation}/`;
  const master = ["#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-INDEPENDENT-SEGMENTS"];
  for (const size of [320, 640]) {
    master.push(`#EXT-X-STREAM-INF:BANDWIDTH=1000000,CODECS="avc1.64001e,mp4a.40.2",RESOLUTION=${size}x${size / 16 * 9},FRAME-RATE=24.000`, `v${size}/index.m3u8`);
    objects.set(`v${size}/index.m3u8`, Buffer.from('#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4.000000,\nsegment-000000.m4s\n#EXT-X-ENDLIST\n'));
    // Synthetic transport bytes, NOT real encoded/decoded media.
    objects.set(`v${size}/init.mp4`, Buffer.from(`synthetic-init-${size}`));
    objects.set(`v${size}/segment-000000.m4s`, Buffer.from(`synthetic-segment-${size}`));
  }
  objects.set("master.m3u8", Buffer.from(master.join("\n") + "\n"));
  objects.set("poster.jpg", Buffer.from("synthetic-poster"));
  let source: AdaptiveSource | null = { sha256: "e".repeat(64), bytes: 7_834_547_136 };
  const config = { videoId, mediaId, generation, receiptSha256: "" };
  const env = { ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", ARNAUD_ADAPTIVE_PLAYBACK_ENABLED: "true", ARNAUD_ADAPTIVE_PLAYBACK_PILOT_JSON: "" };
  let receipt: AdaptiveReceipt;
  function refresh(change?: (value: AdaptiveReceipt) => void) {
    receipt = {
      version: 1, site: "arnaudbelec", videoId, mediaId, generation, sourceSha256: "e".repeat(64), sourceBytes: 7_834_547_136, profile: "film",
      assets: [...objects].filter(([path]) => path !== "receipt.json").map(([path, bytes]) => ({ path, size: bytes.length, contentType: adaptiveAssetPolicy(path)!.type, sha256: sha(bytes) })),
    };
    change?.(receipt);
    const bytes = Buffer.from(JSON.stringify(receipt));
    objects.set("receipt.json", bytes);
    config.receiptSha256 = sha(bytes);
    env.ARNAUD_ADAPTIVE_PLAYBACK_PILOT_JSON = JSON.stringify(config);
  }
  refresh();
  let checks = 0;
  const reads: string[] = [];
  const overrides = new Map<string, { size?: number; contentType?: string; bytes?: Buffer }>();
  const handler = createAdaptiveHandler({
    env, getSource: async () => { checks++; return source; },
    read: async key => {
      reads.push(key);
      assert.ok(key.startsWith(prefix));
      const path = key.slice(prefix.length), bytes = overrides.get(path)?.bytes ?? objects.get(path);
      if (!bytes) throw new Error("private-object-key-and-credentials");
      const override = overrides.get(path);
      return {
        size: override?.size ?? bytes.length, contentType: override?.contentType ?? adaptiveAssetPolicy(path)?.type,
        body: (async function* () { yield bytes.subarray(0, 2); yield bytes.subarray(2); })(),
      };
    },
  });
  const request = (path = "master.m3u8", method = "GET", headers?: HeadersInit) => handler(new Request(`https://local.invalid/api/video/${videoId}/adaptive/${generation}/${path}`, { method, headers }), { videoId, generation, asset: path.split("/") });
  return { config, env, objects, reads, overrides, refresh, request, handler, checks: () => checks, revoke: () => { source = null; }, setSource: (value: AdaptiveSource) => { source = value; } };
}

test("native pilot needs explicit exact server config; arbitrary playback URLs are never accepted", () => {
  const f = fixture();
  assert.deepEqual(adaptiveConfig(f.env), f.config);
  assert.equal(isNativeAdaptiveUrl(adaptiveMasterUrl(f.config)), true);
  for (const value of ["https://private.invalid/master.m3u8", "//private.invalid/master.m3u8", `${adaptiveMasterUrl(f.config)}?signed=secret`, "/api/cms/media/file/a.m3u8", adaptiveMasterUrl(f.config).replace(generation, "..")]) assert.equal(isNativeAdaptiveUrl(value), false);
  for (const patch of [
    { ARNAUD_ADAPTIVE_PLAYBACK_ENABLED: "false" }, { ARNAUD_CMS_ENABLED: "false" }, { ARNAUD_SITE_EXPANSION_ENABLED: "false" },
    { ARNAUD_ADAPTIVE_PLAYBACK_PILOT_JSON: "{}" }, { ARNAUD_ADAPTIVE_PLAYBACK_PILOT_JSON: JSON.stringify({ ...f.config, playbackUrl: "https://untrusted.invalid" }) },
    { ARNAUD_ADAPTIVE_PLAYBACK_PILOT_JSON: JSON.stringify({ ...f.config, receiptSha256: f.config.receiptSha256.toUpperCase() }) },
  ]) assert.equal(adaptiveConfig({ ...f.env, ...patch }), null);
});

test("every GET and HEAD child reauthorizes and verifies the complete receipt and asset, including direct segments", async () => {
  const f = fixture();
  for (const path of [...f.objects.keys()].filter(path => path !== "receipt.json")) {
    for (const method of ["GET", "HEAD"]) {
      const before = f.checks(), reads = f.reads.length;
      const response = await f.request(path, method);
      assert.equal(response.status, 200, path);
      assert.equal(f.checks(), before + 1);
      assert.equal(f.reads.length, reads + 2);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("location"), null);
      assert.equal(response.headers.get("etag"), null);
      assert.equal(response.headers.get("content-type"), adaptiveAssetPolicy(path)!.type);
      assert.equal(response.headers.get("content-length"), String(f.objects.get(path)!.length));
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), method === "HEAD" ? Buffer.alloc(0) : f.objects.get(path));
    }
  }
  const before = f.reads.length;
  f.revoke();
  for (const path of ["master.m3u8", "v320/index.m3u8", "v320/init.mp4", "v320/segment-000000.m4s", "poster.jpg"]) assert.equal((await f.request(path)).status, 404);
  assert.equal(f.reads.length, before, "Unpublishing must deny before any private storage read.");
});

test("disabled, wrong selection/generation and invalid/private/traversal paths deny before CMS or storage", async () => {
  const f = fixture();
  for (const asset of [["receipt.json"], ["original"], ["journal-native", "master.mp4"], ["..", "master.m3u8"], ["v320", "%2e%2e", "init.mp4"], ["v320/init.mp4"], ["v320", "segment-1.m4s"]]) {
    assert.equal((await f.handler(new Request("https://local.invalid"), { videoId, generation, asset })).status, 404);
  }
  assert.equal((await f.handler(new Request("https://local.invalid"), { videoId: mediaId, generation, asset: ["master.m3u8"] })).status, 404);
  assert.equal((await f.handler(new Request("https://local.invalid"), { videoId, generation: mediaId, asset: ["master.m3u8"] })).status, 404);
  f.env.ARNAUD_ADAPTIVE_PLAYBACK_ENABLED = "false";
  assert.equal((await f.request()).status, 404);
  assert.equal(f.checks(), 0); assert.equal(f.reads.length, 0);
});

test("receipt byte pin, live original checksum/size and every exact identity are mandatory", async () => {
  for (const change of [
    (f: ReturnType<typeof fixture>) => { f.objects.set("receipt.json", Buffer.from("untrusted receipt")); },
    (f: ReturnType<typeof fixture>) => { f.setSource({ sha256: "a".repeat(64), bytes: 7_834_547_136 }); },
    (f: ReturnType<typeof fixture>) => { f.setSource({ sha256: "e".repeat(64), bytes: 7_834_547_135 }); },
    (f: ReturnType<typeof fixture>) => { f.refresh(value => { value.videoId = mediaId; }); },
    (f: ReturnType<typeof fixture>) => { f.refresh(value => { value.mediaId = videoId; }); },
    (f: ReturnType<typeof fixture>) => { f.refresh(value => { value.generation = videoId; }); },
    (f: ReturnType<typeof fixture>) => { f.refresh(value => { Object.assign(value, { site: "anya" }); }); },
    (f: ReturnType<typeof fixture>) => { f.refresh(value => { Object.assign(value, { profile: "silent-loop" }); }); },
  ]) {
    const f = fixture(); change(f);
    assert.equal((await f.request()).status, 404);
    assert.equal(f.reads.length, 1);
  }
});

test("asset bytes, length and MIME are rechecked even for HEAD, Range and a previously successful generation", async () => {
  for (const override of [
    { bytes: Buffer.from("wrong-segment") }, { contentType: "application/octet-stream" }, { size: 1 },
    { size: ADAPTIVE_LIMITS.segment + 1 }, { bytes: Buffer.alloc(0) },
  ]) {
    const f = fixture();
    assert.equal((await f.request("v320/segment-000000.m4s")).status, 200);
    f.overrides.set("v320/segment-000000.m4s", override);
    for (const method of ["GET", "HEAD"]) assert.equal((await f.request("v320/segment-000000.m4s", method, { Range: "bytes=0-1" })).status, 404);
  }
});

test("receipt rejects duplicates, unknown fields, unsafe paths, missing dependencies, gaps and bounded-size breaches", () => {
  const changes: ((value: AdaptiveReceipt) => void)[] = [
    value => { value.assets.push(value.assets[0]); },
    value => { Object.assign(value, { playbackUrl: "https://untrusted.invalid" }); },
    value => { value.assets[0].path = "../original.mp4"; },
    value => { value.assets[0].path = "v320/%2finit.mp4"; },
    value => { value.assets[0].sha256 = "a".repeat(63) + "Z"; },
    value => { value.assets[0].contentType = "text/html"; },
    value => { value.assets[0].size = ADAPTIVE_LIMITS.playlist + 1; },
    value => { value.assets = value.assets.filter(asset => asset.path !== "v320/init.mp4"); },
    value => { value.assets = value.assets.filter(asset => asset.path !== "poster.jpg"); },
    value => { value.assets = value.assets.filter(asset => !asset.path.startsWith("v320/")); },
    value => { value.assets.find(asset => asset.path === "v320/segment-000000.m4s")!.path = "v320/segment-000001.m4s"; },
    value => { value.assets = Array.from({ length: ADAPTIVE_LIMITS.assets + 1 }, () => value.assets[0]); },
  ];
  for (const change of changes) {
    const f = fixture(); f.refresh(change);
    assert.throws(() => parseAdaptiveReceipt(f.objects.get("receipt.json")!, f.config, { sha256: "e".repeat(64), bytes: 7_834_547_136 }));
  }
});

test("even a freshly pinned receipt cannot authorize remote, hidden, absolute or unlisted playlist children", async () => {
  for (const [path, replacement] of [
    ["master.m3u8", text => text.replace("v320/index.m3u8", "https://untrusted.invalid/stream.m3u8")],
    ["master.m3u8", text => text + '#EXT-X-SESSION-KEY:METHOD=AES-128,URI="https://untrusted.invalid/key"\n'],
    ["master.m3u8", text => text.replace("v320/index.m3u8", "v640/index.m3u8")],
    ["v320/index.m3u8", text => text.replace('URI="init.mp4"', 'URI="/journal-native/original.mp4"')],
    ["v320/index.m3u8", text => text.replace("segment-000000.m4s", "segment-000001.m4s")],
    ["v320/index.m3u8", text => text.replace("segment-000000.m4s", "segment-000000.m4s?signature=untrusted")],
    ["v320/index.m3u8", text => text.replace("#EXT-X-ENDLIST", '#EXT-X-KEY:METHOD=AES-128,URI="data:bad"\n#EXT-X-ENDLIST')],
  ] satisfies [string, (text: string) => string][]) {
    const f = fixture();
    f.objects.set(path, Buffer.from(replacement(f.objects.get(path)!.toString())));
    f.refresh();
    assert.equal((await f.request(path)).status, 404, path);
  }
});

test("single ranges and suffixes are served only after whole-asset verification; invalid/multiple ranges return 416", async () => {
  const f = fixture(), bytes = f.objects.get("v320/segment-000000.m4s")!;
  for (const [range, expected] of [["bytes=0-2", bytes.subarray(0, 3)], ["bytes=2-", bytes.subarray(2)], ["bytes=-4", bytes.subarray(-4)]] as const) {
    const response = await f.request("v320/segment-000000.m4s", "GET", { Range: range });
    assert.equal(response.status, 206);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
  }
  for (const range of ["bytes=999-", "bytes=2-1", "bytes=-0", "bytes=0-1,3-4", "bytes=-", "bytes=999999999999999999999999-"]) {
    const response = await f.request("v320/segment-000000.m4s", "HEAD", { Range: range });
    assert.equal(response.status, 416);
    assert.equal(response.headers.get("content-range"), `bytes */${bytes.length}`);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});

test("missing objects, cancelled requests and method failures reveal no storage identities or errors", async () => {
  const f = fixture();
  f.objects.delete("receipt.json");
  const response = await f.request();
  assert.equal(response.status, 404);
  assert.equal(await response.text(), "");
  assert.equal(response.headers.get("location"), null);
  assert.equal((await f.request("master.m3u8", "POST")).status, 405);
  const controller = new AbortController(); controller.abort();
  const cancelled = await f.handler(new Request("https://local.invalid", { signal: controller.signal }), { videoId, generation, asset: ["master.m3u8"] });
  assert.equal(cancelled.status, 404);
});
