import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ADAPTIVE_PILOT_GATES, PILOT_SNAPSHOT_MAX_AGE_MS, parseAdaptivePilotInput, reviewAdaptivePilot, type AdaptivePilotInput } from "./adaptive-pilot";
import type { Manifest } from "../cms/original-import/core";
import { localOriginal } from "../cms/original-import/source";
import { parseArguments } from "../../scripts/cms/review-adaptive-pilot";

const now = Date.parse("2026-12-12T12:00:00.000Z");
const videoId = "12345678-1234-4234-8234-123456789abc";
const mediaId = "22345678-1234-4234-8234-123456789abc";
const otherId = "32345678-1234-4234-8234-123456789abc";
function fixture(): AdaptivePilotInput {
  return {
    version: 1, site: "arnaudbelec", selectedVideoId: videoId, selectedFilmMediaId: mediaId,
    snapshot: {
      readMode: "published-main", capturedAt: new Date(now).toISOString(), cmsEnabled: true, siteExpansionEnabled: true, bucket: "arnaudbelec-staging",
      video: { id: videoId, _status: "published", videoSource: "upload", film: mediaId, editRevision: 3 },
      media: { id: mediaId, filename: `${mediaId}.mp4`, mimeType: "video/mp4", filesize: 7_834_547_136, verified: true, sha256: "a".repeat(64), prefix: "journal-native", _objectKey: `large-originals/${mediaId}`, uploadIdentity: mediaId },
    },
  };
}
function original(input = fixture()): Manifest {
  return {
    filename: "retained local master.mp4", bytes: input.snapshot.media.filesize, sha256: input.snapshot.media.sha256!,
    identity: { path: "/private/do-not-serialize", ino: "private-inode" },
    probe: { duration: 606.272, width: 3840, height: 2160, videoCodec: "h264", audioCodecs: ["aac"] },
  };
}

test("exact >5 GiB uploaded primary yields review evidence only, never runtime or publication authority", async () => {
  const input = fixture(), frozen = structuredClone(input);
  const result = await reviewAdaptivePilot(input, async () => original(), now);
  assert.equal(result.eligibleForDerivativeReview, true);
  assert.equal(result.runtimeEnabled, false);
  assert.equal(result.publicationAuthorized, false);
  assert.equal(result.original?.key, `journal-native/large-originals/${mediaId}/${mediaId}.mp4`);
  assert.equal(result.original?.bytes, 7_834_547_136);
  assert.equal(result.originalFallback, `/api/cms/media/file/${mediaId}.mp4`);
  assert.deepEqual(result.requiredGates, [...ADAPTIVE_PILOT_GATES]);
  assert.doesNotMatch(JSON.stringify(result), /do-not-serialize|private-inode|playbackUrl|https:/);
  assert.deepEqual(input, frozen);
});

test("native private layout and blank legacy source remain eligible without relabelling originals", async () => {
  const input = fixture();
  input.snapshot.media = { ...input.snapshot.media, _objectKey: otherId, uploadIdentity: otherId, filename: "film with spaces.mp4", filesize: 123 };
  input.snapshot.video.videoSource = null;
  const result = await reviewAdaptivePilot(input, async () => original(input), now);
  assert.equal(result.eligibleForDerivativeReview, true);
  assert.equal(result.original?.key, `journal-native/${otherId}/film with spaces.mp4`);
  assert.equal(result.originalFallback, "/api/cms/media/file/film%20with%20spaces.mp4");
});

test("drafts, inactive retained films, disabled loaders and mismatched exact selections are denied before opening a master", async () => {
  const cases: [string, (input: AdaptivePilotInput) => void][] = [
    ["project-not-published", input => { input.snapshot.video._status = "draft"; }],
    ["primary-source-not-upload", input => { input.snapshot.video.videoSource = "youtube"; }],
    ["primary-source-not-upload", input => { input.snapshot.video.videoSource = "none"; }],
    ["cms-or-expansion-disabled", input => { input.snapshot.cmsEnabled = false; }],
    ["cms-or-expansion-disabled", input => { input.snapshot.siteExpansionEnabled = false; }],
    ["exact-primary-selection-mismatch", input => { input.selectedVideoId = otherId; }],
    ["exact-primary-selection-mismatch", input => { input.selectedFilmMediaId = otherId; }],
    ["exact-primary-selection-mismatch", input => { input.snapshot.video.film = otherId; }],
    ["exact-primary-selection-mismatch", input => { input.snapshot.video.film = null; }],
    ["original-not-verified-mp4", input => { input.snapshot.media.verified = false; }],
    ["original-not-verified-mp4", input => { input.snapshot.media.sha256 = null; }],
    ["original-not-verified-mp4", input => { input.snapshot.media.mimeType = "image/png"; }],
    ["original-size-policy-exceeded", input => { input.snapshot.media.filesize = 8 * 1024 ** 3 + 1; }],
  ];
  for (const [denial, change] of cases) {
    const input = fixture(); change(input);
    const result = await reviewAdaptivePilot(input, async () => { throw new Error("Denied snapshot must not open original."); }, now);
    assert.ok(result.denials.includes(denial), denial);
    assert.equal(result.eligibleForDerivativeReview, false);
    assert.equal(result.original, null);
    assert.equal(result.originalFallback, null);
  }
});

test("publication changes between two offline reviews revoke eligibility rather than reusing earlier evidence", async () => {
  const input = fixture();
  assert.equal((await reviewAdaptivePilot(input, async () => original(), now)).eligibleForDerivativeReview, true);
  input.snapshot.video._status = "draft";
  const result = await reviewAdaptivePilot(input, async () => { throw new Error("Must not scan."); }, now);
  assert.equal(result.eligibleForDerivativeReview, false);
  assert.equal(result.publicationAuthorized, false);
});

test("future, stale and invalid review clocks fail closed", async () => {
  for (const clock of [now - 1, now + PILOT_SNAPSHOT_MAX_AGE_MS + 1, NaN, Infinity]) {
    const result = await reviewAdaptivePilot(fixture(), async () => { throw new Error("Must not scan."); }, clock);
    assert.deepEqual(result.denials, ["snapshot-not-fresh"]);
  }
  assert.equal((await reviewAdaptivePilot(fixture(), async () => original(), now + PILOT_SNAPSHOT_MAX_AGE_MS)).eligibleForDerivativeReview, true);
});

test("private bucket and installed immutable source layout are mandatory, not user-supplied URL or path authority", async () => {
  const changes: ((input: AdaptivePilotInput) => void)[] = [
    input => { input.snapshot.bucket = "arnaudbelec"; },
    input => { input.snapshot.bucket = "anya-private-videos"; },
    input => { input.snapshot.media.prefix = "videos"; },
    input => { input.snapshot.media._objectKey = "../other"; },
    input => { input.snapshot.media._objectKey = "%2e%2e"; },
    input => { input.snapshot.media._objectKey = "https://private.invalid/master"; },
    input => { input.snapshot.media._objectKey = `large-originals/${otherId}`; },
    input => { input.snapshot.media.uploadIdentity = otherId; },
    input => { input.snapshot.media.filename = "../master.mp4"; },
    input => { input.snapshot.media.filename = "master%2fother.mp4"; },
    input => { input.snapshot.media.filename = "master.mp4?signature=private"; },
    input => { input.snapshot.media.filename = "master.mp4#private"; },
    input => { input.snapshot.media.filename = `${otherId}.mp4`; },
  ];
  for (const change of changes) {
    const input = fixture(); change(input);
    const result = await reviewAdaptivePilot(input, async () => { throw new Error("Must not scan."); }, now);
    assert.ok(result.denials.includes("private-source-scope-denied"));
    assert.equal(result.original, null);
  }
});

test("minimal schema rejects extra URL/credential/relationship fields, unknown source modes and malformed scalar values", () => {
  for (const target of ["root", "snapshot", "video", "media"]) {
    const input = fixture();
    const object = target === "root" ? input : target === "snapshot" ? input.snapshot : input.snapshot[target as "video" | "media"];
    Object.assign(object, { playbackUrl: "https://private.invalid/master.m3u8?signature=secret" });
    assert.throws(() => parseAdaptivePilotInput(input), /exact minimal/);
  }
  const changes = [
    { site: "anya" }, { version: 2 }, { selectedVideoId: "not-a-uuid" },
  ];
  for (const change of changes) assert.throws(() => parseAdaptivePilotInput({ ...fixture(), ...change }), /Invalid/);
  for (const change of [{ editRevision: -1 }, { videoSource: "arbitrary" }, { film: [] }, { _status: "archived" }]) {
    const input = fixture(); Object.assign(input.snapshot.video, change);
    assert.throws(() => parseAdaptivePilotInput(input), /Invalid/);
  }
  for (const change of [{ filesize: 1.5 }, { filesize: Number.MAX_SAFE_INTEGER + 1 }, { sha256: "etag-is-not-sha256" }, { filename: "film\n.mp4" }]) {
    const input = fixture(); Object.assign(input.snapshot.media, change);
    assert.throws(() => parseAdaptivePilotInput(input), /Invalid/);
  }
  for (const capturedAt of ["2026-02-30T12:00:00.000Z", "2026-12-12", "invalid"]) {
    const input = fixture(); input.snapshot.capturedAt = capturedAt;
    assert.throws(() => parseAdaptivePilotInput(input), /Invalid/);
  }
  assert.throws(() => parseAdaptivePilotInput({ ...fixture(), snapshot: [] }));
});

test("full local byte count and SHA-256 must agree with the immutable CMS receipt", async () => {
  for (const change of [{ bytes: 7_834_547_135 }, { sha256: "b".repeat(64) }]) {
    const result = await reviewAdaptivePilot(fixture(), async () => ({ ...original(), ...change }), now);
    assert.deepEqual(result.denials, ["local-original-does-not-match-cms"]);
    assert.equal(result.original, null);
    assert.equal(result.originalFallback, null);
  }
});

test("conservative shared processor admission checks duration and coded dimensions without claiming display fidelity", async () => {
  for (const change of [{ duration: 1800.001 }, { width: 4098 }, { height: 4098 }, { width: 3000, height: 3000 }]) {
    const result = await reviewAdaptivePilot(fixture(), async () => ({ ...original(), probe: { ...original().probe, ...change } }), now);
    assert.deepEqual(result.denials, ["shared-processor-policy-exceeded"]);
  }
  for (const change of [{ videoCodec: "hevc" }, { audioCodecs: ["pcm"] }]) {
    await assert.rejects(reviewAdaptivePilot(fixture(), async () => ({ ...original(), probe: { ...original().probe, ...change } }), now), /H.264\/AAC/);
  }
});

test("CLI defaults to help and has no write, credential, URL, playback or production options", () => {
  assert.equal(parseArguments([]), null);
  assert.equal(parseArguments(["--help"]), null);
  assert.ok(parseArguments(["--snapshot", "fixture.json", "--file", "fixture.mp4"]));
  for (const args of [
    ["--upload"], ["--snapshot", "one"], ["--snapshot", "one", "--snapshot", "two", "--file", "master"],
    ["--snapshot", "one", "--file", "https://private.invalid/master.mp4"],
    ["--snapshot", "//private.invalid/manifest", "--file", "master"],
    ["--snapshot", "one", "--file", "master", "--enable", "true"],
    ["--snapshot", "one", "--file", "master", "--help"],
  ]) assert.throws(() => parseArguments(args));
});

let hasMediaTools = true;
try { for (const name of ["ffmpeg", "ffprobe"]) execFileSync(name, ["-version"], { stdio: "ignore" }); }
catch { hasMediaTools = false; }

test("real local MP4 fixture: streamed byte/probe adapter and CLI preserve originals, emit no local identity, and deny drafts", { skip: !hasMediaTools }, async () => {
  const exec = promisify(execFile);
  const directory = await mkdtemp(join(tmpdir(), "arnaud-adaptive-review-"));
  const path = join(directory, "synthetic.mp4");
  const snapshotPath = join(directory, "snapshot.json");
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, LANG: "C", NODE_ENV: "test" };
  const script = fileURLToPath(new URL("../../scripts/cms/review-adaptive-pilot.ts", import.meta.url));
  const root = fileURLToPath(new URL("../../", import.meta.url));
  try {
    await exec("ffmpeg", ["-v", "error", "-nostdin", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "0.25", "-c:v", "libx264", "-threads:v", "1", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", path], { env, timeout: 30_000 });
    const before = await readFile(path), observed = await localOriginal(path).scan();
    const input = fixture();
    input.snapshot.capturedAt = new Date().toISOString();
    input.snapshot.media.filesize = before.length;
    input.snapshot.media.sha256 = createHash("sha256").update(before).digest("hex");
    assert.equal(observed.sha256, input.snapshot.media.sha256);
    assert.deepEqual(observed.probe.audioCodecs, ["aac"]);
    await writeFile(snapshotPath, JSON.stringify(input), { mode: 0o600 });
    const result = await exec(process.execPath, ["--import", "tsx", script, "--snapshot", snapshotPath, "--file", path], { cwd: root, env, timeout: 30_000 });
    const report = JSON.parse(result.stdout);
    assert.equal(report.eligibleForDerivativeReview, true);
    assert.equal(report.runtimeEnabled, false);
    assert.equal(report.original.sha256, observed.sha256);
    assert.doesNotMatch(result.stdout, /synthetic\.mp4|arnaud-adaptive-review|identity|ino|dev\//);
    assert.equal(result.stderr, "");
    input.snapshot.video._status = "draft";
    await writeFile(snapshotPath, JSON.stringify(input));
    await assert.rejects(exec(process.execPath, ["--import", "tsx", script, "--snapshot", snapshotPath, "--file", join(directory, "must-not-open.mp4")], { cwd: root, env, timeout: 30_000 }), error => {
      const result = error as Error & { code: number; stdout: string };
      assert.equal(result.code, 2);
      assert.deepEqual(JSON.parse(result.stdout).denials, ["project-not-published"]);
      return true;
    });
    await writeFile(snapshotPath, "x".repeat(32 * 1024 + 1));
    await assert.rejects(exec(process.execPath, ["--import", "tsx", script, "--snapshot", snapshotPath, "--file", path], { cwd: root, env, timeout: 30_000 }), error => {
      const result = error as Error & { code: number; stdout: string; stderr: string };
      assert.equal(result.code, 1);
      assert.equal(result.stdout, "");
      assert.doesNotMatch(result.stderr, /synthetic\.mp4|arnaud-adaptive-review/);
      return true;
    });
    assert.deepEqual(await readFile(path), before);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
