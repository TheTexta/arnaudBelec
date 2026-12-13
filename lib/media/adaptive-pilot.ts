import { MAX_ORIGINAL_BYTES, PRIVATE_BUCKET, validateManifest, type Manifest } from "../cms/original-import/core";
import { effectiveVideoSource } from "./youtube";

// Review only. Nothing in the public application imports this module.
// A local snapshot is evidence to review, never a publication capability.
export const PILOT_SNAPSHOT_MAX_AGE_MS = 15 * 60_000;
export const ADAPTIVE_PILOT_GATES = [
  "approved-scoped-existing-source-adapter",
  "trusted-immutable-derivative-lineage-and-byte-verification",
  "live-cms-authorization-for-every-playlist-init-segment-and-poster",
  "approved-hls-player-and-original-fallback-acceptance",
  "independent-restore-and-separately-approved-production-pilot",
] as const;

type Video = { id: string; _status: "published" | "draft"; videoSource: "upload" | "youtube" | "none" | null; film: string | null; editRevision: number };
type Media = { id: string; filename: string; mimeType: string; filesize: number; verified: boolean; sha256: string | null; prefix: string; _objectKey: string; uploadIdentity: string };
export type AdaptivePilotInput = {
  version: 1;
  site: "arnaudbelec";
  selectedVideoId: string;
  selectedFilmMediaId: string;
  snapshot: {
    readMode: "published-main";
    capturedAt: string;
    cmsEnabled: boolean;
    siteExpansionEnabled: boolean;
    bucket: string;
    video: Video;
    media: Media;
  };
};

function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
    throw new Error("Expected the exact minimal pilot snapshot schema; URLs, secrets and extra fields are not accepted.");
  }
  return value as Record<string, unknown>;
}
const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 255 && !/[\u0000-\u001f\u007f]/.test(value);
const positiveInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function parseAdaptivePilotInput(value: unknown): AdaptivePilotInput {
  const root = object(value, ["version", "site", "selectedVideoId", "selectedFilmMediaId", "snapshot"]);
  const snapshot = object(root.snapshot, ["readMode", "capturedAt", "cmsEnabled", "siteExpansionEnabled", "bucket", "video", "media"]);
  const video = object(snapshot.video, ["id", "_status", "videoSource", "film", "editRevision"]);
  const media = object(snapshot.media, ["id", "filename", "mimeType", "filesize", "verified", "sha256", "prefix", "_objectKey", "uploadIdentity"]);
  if (root.version !== 1 || root.site !== "arnaudbelec" || !uuid(root.selectedVideoId) || !uuid(root.selectedFilmMediaId) ||
      snapshot.readMode !== "published-main" || typeof snapshot.capturedAt !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(snapshot.capturedAt) ||
      !Number.isFinite(Date.parse(snapshot.capturedAt)) || new Date(snapshot.capturedAt).toISOString() !== snapshot.capturedAt ||
      typeof snapshot.cmsEnabled !== "boolean" || typeof snapshot.siteExpansionEnabled !== "boolean" || !text(snapshot.bucket) ||
      !uuid(video.id) || !["published", "draft"].includes(String(video._status)) ||
      ![null, "upload", "youtube", "none"].some(source => source === video.videoSource) || (video.film !== null && !uuid(video.film)) ||
      typeof video.editRevision !== "number" || !Number.isSafeInteger(video.editRevision) || video.editRevision < 0 ||
      !uuid(media.id) || !text(media.filename) || !text(media.mimeType) || !positiveInteger(media.filesize) ||
      typeof media.verified !== "boolean" || (media.sha256 !== null && (typeof media.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(media.sha256))) ||
      !text(media.prefix) || !text(media._objectKey) || !text(media.uploadIdentity)) {
    throw new Error("Invalid pilot snapshot values.");
  }
  return structuredClone(value) as AdaptivePilotInput;
}

function sourceKey(media: Media) {
  if (media.prefix !== "journal-native" || !/\.mp4$/i.test(media.filename) || /[/\\%?#]/.test(media.filename)) return null;
  // Existing immutable layout is prefix / _objectKey / filename. The private
  // importer uses its Media UUID, not a full object path, as uploadIdentity.
  const native = uuid(media._objectKey) && media.uploadIdentity === media._objectKey;
  const imported = media._objectKey === `large-originals/${media.id}` &&
    media.uploadIdentity === media.id && media.filename === `${media.id}.mp4`;
  return native || imported ? `${media.prefix}/${media._objectKey}/${media.filename}` : null;
}

function snapshotDenials(input: AdaptivePilotInput, now: number) {
  const { snapshot, selectedVideoId, selectedFilmMediaId } = input;
  const { video, media } = snapshot;
  const age = now - Date.parse(snapshot.capturedAt);
  const denied: string[] = [];
  if (!Number.isFinite(now) || age < 0 || age > PILOT_SNAPSHOT_MAX_AGE_MS) denied.push("snapshot-not-fresh");
  if (!snapshot.cmsEnabled || !snapshot.siteExpansionEnabled) denied.push("cms-or-expansion-disabled");
  if (video.id !== selectedVideoId || media.id !== selectedFilmMediaId || video.film !== selectedFilmMediaId) denied.push("exact-primary-selection-mismatch");
  if (video._status !== "published") denied.push("project-not-published");
  if (effectiveVideoSource(video.videoSource, Boolean(video.film)) !== "upload") denied.push("primary-source-not-upload");
  if (!media.verified || !media.sha256 || media.mimeType !== "video/mp4") denied.push("original-not-verified-mp4");
  if (media.filesize > MAX_ORIGINAL_BYTES) denied.push("original-size-policy-exceeded");
  if (snapshot.bucket !== PRIVATE_BUCKET || !sourceKey(media)) denied.push("private-source-scope-denied");
  return denied;
}

// Metadata can establish only a candidate for the separately approved operator.
// It cannot establish codecs, complete master bytes, processing or permission.
export function reviewAdaptiveMetadata(value: unknown, now = Date.now()) {
  const input = parseAdaptivePilotInput(value);
  const denials = snapshotDenials(input, now);
  return { eligibleForMetadataReview: denials.length === 0, denials, evidence: denials.length ? null : input };
}

export async function reviewAdaptivePilot(
  value: unknown,
  scanOriginal: () => Promise<Manifest>,
  now = Date.now(),
) {
  const input = parseAdaptivePilotInput(value);
  const denied = snapshotDenials(input, now);
  let original: Manifest | undefined;
  if (!denied.length) {
    original = await scanOriginal();
    validateManifest(original);
    const { media } = input.snapshot;
    if (original.bytes !== media.filesize || original.sha256 !== media.sha256) denied.push("local-original-does-not-match-cms");
    // Conservative admission to the existing shared bounded film profile, not
    // proof of display/SAR/HDR fidelity or of an available Arnaud service account.
    const { duration, width, height } = original.probe;
    if (duration > 1800 || width > 4096 || height > 4096 || width * height > 8_847_360) denied.push("shared-processor-policy-exceeded");
  }
  const eligible = denied.length === 0;
  return {
    version: 1,
    site: "arnaudbelec",
    scope: "offline-derivative-review-only",
    runtimeEnabled: false,
    publicationAuthorized: false,
    eligibleForDerivativeReview: eligible,
    denials: denied,
    selectedVideoId: input.selectedVideoId,
    selectedFilmMediaId: input.selectedFilmMediaId,
    snapshotCapturedAt: input.snapshot.capturedAt,
    snapshotEditRevision: input.snapshot.video.editRevision,
    // Never echo paths, signed URLs, arbitrary input metadata or denied sources.
    original: eligible && original ? {
      bucket: PRIVATE_BUCKET,
      key: sourceKey(input.snapshot.media),
      bytes: original.bytes,
      sha256: original.sha256,
      probe: { duration: original.probe.duration, width: original.probe.width, height: original.probe.height, videoCodec: original.probe.videoCodec, audioCodecs: [...original.probe.audioCodecs] },
    } : null,
    originalFallback: eligible ? `/api/cms/media/file/${encodeURIComponent(input.snapshot.media.filename)}` : null,
    requiredGates: [...ADAPTIVE_PILOT_GATES],
  };
}
