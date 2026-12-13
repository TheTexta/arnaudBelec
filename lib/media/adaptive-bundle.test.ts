import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { verifyBundle } from "../../scripts/cms/verify-adaptive-bundle";
import { adaptiveAssetPolicy } from "./adaptive-delivery";

let hasMediaTools = true;
try { for (const name of ["ffmpeg", "ffprobe"]) execFileSync(name, ["-version"], { stdio: "ignore" }); }
catch { hasMediaTools = false; }
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("offline bundle command verifies synthetic GET/HEAD assets and denies withdrawal without more private reads", { skip: !hasMediaTools }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "arnaud-adaptive-bundle-"));
  try {
    const original = join(directory, "synthetic.mp4"), bundle = join(directory, "bundle");
    await mkdir(bundle);
    await promisify(execFile)("ffmpeg", [
      "-v", "error", "-nostdin", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24",
      "-t", "0.25", "-c:v", "libx264", "-threads:v", "1", "-preset", "ultrafast", "-pix_fmt", "yuv420p", original,
    ], { env: { PATH: process.env.PATH, LANG: "C", NODE_ENV: "test" }, timeout: 30_000 });
    const master = await readFile(original);
    // Deliberately synthetic receipt/child bytes: delivery-contract acceptance,
    // not encoding, browser playback, private source access or real film approval.
    const files: Record<string, Buffer> = {
      "master.m3u8": Buffer.from('#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-STREAM-INF:BANDWIDTH=200000,CODECS="avc1.42e01e",RESOLUTION=640x360,FRAME-RATE=24\nv360/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=400000,CODECS="avc1.42e01e",RESOLUTION=1280x720,FRAME-RATE=24\nv720/index.m3u8\n'),
      "poster.jpg": Buffer.from("synthetic poster bytes"),
    };
    for (const variant of ["v360", "v720"]) {
      await mkdir(join(bundle, variant));
      files[`${variant}/index.m3u8`] = Buffer.from('#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-TARGETDURATION:1\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:0.25,\nsegment-000000.m4s\n#EXT-X-ENDLIST\n');
      files[`${variant}/init.mp4`] = Buffer.from(`synthetic init ${variant}`);
      files[`${variant}/segment-000000.m4s`] = Buffer.from(`synthetic segment ${variant}`);
    }
    for (const [path, bytes] of Object.entries(files)) await writeFile(join(bundle, path), bytes);
    const receipt = Buffer.from(JSON.stringify({
      version: 1, site: "arnaudbelec",
      videoId: "12345678-1234-4234-8234-123456789abc", mediaId: "22345678-1234-4234-8234-123456789abc",
      generation: "32345678-1234-4234-8234-123456789abc", sourceSha256: sha256(master), sourceBytes: master.length, profile: "film",
      assets: Object.entries(files).map(([path, bytes]) => ({ path, size: bytes.length, contentType: adaptiveAssetPolicy(path)!.type, sha256: sha256(bytes) })),
    }));
    await writeFile(join(bundle, "receipt.json"), receipt);
    const result = await verifyBundle({ bundle, file: original, receiptSha256: sha256(receipt) });
    assert.equal(result.passed, true);
    assert.equal(result.localOnly, true);
    assert.equal(result.nativeBrowserAcceptance, false);
    assert.equal(result.verifiedAssets, 8);
    assert.equal(result.getHeadChecks, 16);
    assert.equal(result.withdrawalDenials, 16);
    assert.deepEqual(await readFile(original), master);
    assert.deepEqual(await readFile(join(bundle, "receipt.json")), receipt);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
