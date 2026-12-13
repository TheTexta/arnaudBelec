import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { AdaptiveDatabase } from "../../lib/media/adaptive-publication";
import { localOriginal } from "../../lib/cms/original-import/source";
import { adaptiveConfig } from "../../lib/media/adaptive-config";
import { ADAPTIVE_LIMITS, adaptiveAssetPolicy, createAdaptiveHandler, parseAdaptiveReceipt } from "../../lib/media/adaptive-delivery";
import { readCurrentAdaptiveSource } from "../../lib/media/adaptive-server";

export const HELP = `Offline synthetic HLS generator → Arnaud GET/HEAD integration.
No .env, credentials, HTTP server, R2/DB, uploads, encoding or writes.

  npm run originals:verify-adaptive -- --bundle /local/generation-directory \\
    --file /local/synthetic.mp4 --receipt-sha256 REVIEWED_64_LOWERCASE_HEX

Uses the real delivery handler and current-publication gate with a mock database
and local file reader. Verifies all assets for GET/HEAD, then removes the mock
published reference and requires denial without further object reads.
This is not native Safari/iOS playback or production publication acceptance.`;

export function parseArguments(args: string[]) {
  if (!args.length || args.length === 1 && ["--help", "-h"].includes(args[0])) return null;
  const values: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    if (!["--bundle", "--file", "--receipt-sha256"].includes(key) || values[key] || !value || value.startsWith("-") ||
        /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//")) throw new Error("Expected local bundle/file and reviewed receipt digest.");
    values[key] = value;
  }
  if (!values["--bundle"] || !values["--file"] || !/^[a-f0-9]{64}$/.test(values["--receipt-sha256"] ?? "")) throw new Error("Missing integration inputs.");
  return { bundle: resolve(values["--bundle"]), file: resolve(values["--file"]), receiptSha256: values["--receipt-sha256"] };
}

export async function verifyBundle(options: NonNullable<ReturnType<typeof parseArguments>>) {
  const bundle = await realpath(options.bundle);
  const file = await open(join(bundle, "receipt.json"), "r");
  let receiptBytes: Buffer;
  try {
    const buffer = Buffer.alloc(ADAPTIVE_LIMITS.receipt + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (!bytesRead || bytesRead > ADAPTIVE_LIMITS.receipt) throw new Error("Receipt exceeds bounds.");
    receiptBytes = buffer.subarray(0, bytesRead);
  } finally { await file.close(); }
  const candidate = JSON.parse(receiptBytes.toString("utf8"));
  const env = {
    ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", ARNAUD_ADAPTIVE_PLAYBACK_ENABLED: "true",
    ARNAUD_ADAPTIVE_PLAYBACK_PILOT_JSON: JSON.stringify({ videoId: candidate.videoId, mediaId: candidate.mediaId, generation: candidate.generation, receiptSha256: options.receiptSha256 }),
  };
  const config = adaptiveConfig(env);
  if (!config) throw new Error("Invalid pinned selection.");
  const original = await localOriginal(options.file).scan();
  const receipt = parseAdaptiveReceipt(receiptBytes, config, { sha256: original.sha256, bytes: original.bytes });
  let published = true, reads = 0;
  const database = { query: async (query: { text: string }) => ({ rows: [query.text.includes("FROM arnaud_cms.videos v")
    ? { id: config.videoId, _status: published ? "published" : "draft", videoSource: "upload", film: config.mediaId, editRevision: "3", referenced: published, filmVerified: true }
    : { id: config.mediaId, verified: true, mimeType: "video/mp4", sha256: original.sha256, filesize: String(original.bytes) }] }),
  } as unknown as AdaptiveDatabase;
  const prefix = `adaptive/${config.mediaId}/${config.generation}/`;
  const handler = createAdaptiveHandler({
    env, getSource: selection => readCurrentAdaptiveSource(database, selection),
    read: async key => {
      reads++;
      assert.ok(key.startsWith(prefix));
      const relative = key.slice(prefix.length);
      assert.ok(relative === "receipt.json" || adaptiveAssetPolicy(relative));
      const path = join(bundle, relative);
      assert.equal(await realpath(path), path, "Fixture assets must not escape through symlinks.");
      const metadata = await stat(path);
      assert.ok(metadata.isFile());
      const stream = createReadStream(path);
      return { size: metadata.size, contentType: adaptiveAssetPolicy(relative)?.type, body: stream, cancel: () => stream.destroy() };
    },
  });
  const request = (path: string, method: string) => handler(new Request(`https://local.invalid/api/video/${config.videoId}/adaptive/${config.generation}/${path}`, { method }), { videoId: config.videoId, generation: config.generation, asset: path.split("/") });
  for (const asset of receipt.assets) {
    for (const method of ["GET", "HEAD"]) {
      const response = await request(asset.path, method);
      assert.equal(response.status, 200, `${method} ${asset.path}`);
      assert.equal(response.headers.get("content-type"), asset.contentType);
      assert.equal(response.headers.get("content-length"), String(asset.size));
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("location"), null);
      assert.equal((await response.arrayBuffer()).byteLength, method === "HEAD" ? 0 : asset.size);
    }
  }
  const before = reads;
  published = false;
  for (const asset of receipt.assets) for (const method of ["GET", "HEAD"]) assert.equal((await request(asset.path, method)).status, 404, `Withdrawn ${method} ${asset.path}`);
  assert.equal(reads, before, "Reference removal must deny before local private object reads.");
  return { passed: true, localOnly: true, nativeBrowserAcceptance: false, verifiedAssets: receipt.assets.length, getHeadChecks: receipt.assets.length * 2, withdrawalDenials: receipt.assets.length * 2, sourceBytes: original.bytes, receiptSha256: config.receiptSha256 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const options = parseArguments(process.argv.slice(2));
  if (!options) console.log(HELP);
  else verifyBundle(options).then(result => console.log(JSON.stringify(result, null, 2))).catch(() => {
    console.error("Offline adaptive integration failed. Check the reviewed receipt, source and complete local bundle; no files were changed.");
    process.exitCode = 1;
  });
}
