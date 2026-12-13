import assert from "node:assert/strict";
import { test } from "node:test";
import type { AdaptiveDatabase } from "./adaptive-publication";
import { readCurrentAdaptiveSource } from "./adaptive-server";
import { GET, HEAD } from "../../app/api/video/[videoId]/adaptive/[generation]/[...asset]/route";
import { toPublicProject } from "../site/public";
import { parseArguments } from "../../scripts/cms/verify-adaptive-bundle";

const config = { videoId: "12345678-1234-4234-8234-123456789abc", mediaId: "22345678-1234-4234-8234-123456789abc", generation: "32345678-1234-4234-8234-123456789abc", receiptSha256: "a".repeat(64) };

test("Postgres adapter checks current published project, saved references and verified film before private checksum metadata", async () => {
  const calls: Record<string, unknown>[] = [];
  let project = { id: config.videoId, _status: "published", videoSource: "upload" as string | null, film: config.mediaId, editRevision: "3", referenced: true, filmVerified: true };
  let media = { id: config.mediaId, verified: true, mimeType: "video/mp4", sha256: "e".repeat(64), filesize: 7_834_547_136 };
  const database = { query: async (options: Record<string, unknown>) => {
    calls.push(options);
    return { rows: [String(options.text).includes("FROM arnaud_cms.videos v") ? project : media] };
  } } as unknown as AdaptiveDatabase;
  assert.deepEqual(await readCurrentAdaptiveSource(database, config), { sha256: media.sha256, bytes: media.filesize });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map(call => call.values), [[config.videoId], [config.mediaId], [config.videoId]]);
  assert.match(String(calls[0].text), /r\.path = 'mediaReferences'/);
  assert.match(String(calls[0].text), /m\.verified = true/);
  assert.doesNotMatch(String(calls[1].text), /filename|prefix|objectkey|upload_identity/);
  assert.equal(calls[0].text, calls[2].text);
  for (const change of [{ _status: "draft" }, { videoSource: "youtube" }, { videoSource: "none" }, { film: config.videoId }, { id: config.mediaId }, { referenced: false }, { filmVerified: false }]) {
    const before: number = calls.length;
    const saved = { ...project };
    project = { ...project, ...change };
    assert.equal(await readCurrentAdaptiveSource(database, config), null);
    assert.equal(calls.length, before + 1);
    project = saved;
  }
  project.videoSource = null;
  assert.ok(await readCurrentAdaptiveSource(database, config), "Legacy uploaded primary remains compatible.");
  for (const change of [{ verified: false }, { mimeType: "image/jpeg" }, { sha256: "etag" }, { filesize: 7_834_547_136.5 }, { id: config.videoId }]) {
    const saved = media; media = { ...media, ...change };
    assert.equal(await readCurrentAdaptiveSource(database, config), null);
    media = saved;
  }
  const before = calls.length;
  const failed = { query: async () => { throw new Error("private-backend-error"); } } as unknown as AdaptiveDatabase;
  await assert.rejects(readCurrentAdaptiveSource(failed, config));
  assert.equal(calls.length, before);
});

test("public DTO selects only the exact configured live uploaded film; previews, other projects and arbitrary CMS URLs cannot opt in", () => {
  const previous = { ...process.env };
  try {
    Object.assign(process.env, { ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", ARNAUD_ADAPTIVE_PLAYBACK_ENABLED: "true", ARNAUD_ADAPTIVE_PLAYBACK_PILOT_JSON: JSON.stringify(config) });
    const raw = { id: config.videoId, _status: "published", videoSource: "upload", adaptivePlayback: "https://untrusted.invalid", film: { id: config.mediaId, verified: true, filename: "original.mp4", mimeType: "video/mp4", sha256: "private", uploadIdentity: "private-original-key" } };
    const dto = toPublicProject(raw, "video");
    assert.equal(dto.adaptivePlayback, `/api/video/${config.videoId}/adaptive/${config.generation}/master.m3u8`);
    assert.doesNotMatch(JSON.stringify(dto), /receiptSha256|private-original-key|untrusted.invalid|"sha256"/);
    for (const change of [{ _status: "draft" }, { videoSource: "youtube" }, { videoSource: "none" }, { id: config.mediaId }, { film: { ...raw.film, id: config.videoId } }, { film: { ...raw.film, verified: false } }]) {
      assert.equal(toPublicProject({ ...raw, ...change }, "video").adaptivePlayback, undefined);
    }
    assert.equal(toPublicProject(raw, "fashion").adaptivePlayback, undefined);
    process.env.ARNAUD_ADAPTIVE_PLAYBACK_ENABLED = "false";
    assert.equal(toPublicProject(raw, "video").adaptivePlayback, undefined);
  } finally { process.env = previous; }
});

test("actual Next GET/HEAD handlers are default-denied with no CMS/R2 configuration or provider calls", async () => {
  const previous = { ...process.env };
  try {
    process.env.ARNAUD_ADAPTIVE_PLAYBACK_ENABLED = "false";
    const context = { params: Promise.resolve({ videoId: config.videoId, generation: config.generation, asset: ["master.m3u8"] }) };
    for (const [method, handler] of [["GET", GET], ["HEAD", HEAD]] as const) {
      const response = await handler(new Request("https://local.invalid", { method }), context);
      assert.equal(response.status, 404);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(await response.text(), "");
    }
  } finally { process.env = previous; }
});

test("generator integration command has only explicit local read inputs and defaults to help", () => {
  assert.equal(parseArguments([]), null);
  assert.ok(parseArguments(["--bundle", "local", "--file", "synthetic.mp4", "--receipt-sha256", "a".repeat(64)]));
  for (const args of [["--upload"], ["--bundle", "https://untrusted.invalid"], ["--file", "x"], ["--bundle", "x", "--file", "y", "--receipt-sha256", "invalid"]]) assert.throws(() => parseArguments(args));
});
