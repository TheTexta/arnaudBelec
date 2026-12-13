import { createHash } from "node:crypto";
import { MEDIA_FORMATS } from "../blog/media";
import { digest } from "./reset";

export type ManagedOriginal = {
  id: string; filename: string; prefix: string; objectKey: string; uploadIdentity: string;
  verified: boolean; sha256: string; bytes: number; mime: string; createdAt: string; fingerprint: string;
};
export type StoredOriginal = { scope: string; key: string; bytes: number; etag: string; sha256: string };
export type DeletionManifest = { media: ManagedOriginal; object: StoredOriginal };
export interface DeletionRepository {
  inspect(id: string): Promise<{ media: ManagedOriginal; blockers: string[] }>;
  reserve(manifest: DeletionManifest, actor: string): Promise<void>;
  objectsRemoved(id: string): Promise<void>;
  finish(manifest: DeletionManifest): Promise<void>;
}
export interface DeletionStorage {
  inspect(media: ManagedOriginal): Promise<StoredOriginal>;
  remove(object: StoredOriginal): Promise<void>;
  absent(object: StoredOriginal): Promise<boolean>;
  close?(): void;
}
// Retained historical receipts and the custom CMS both allow six-hour
// registration after a 10-minute PUT. This is an operator evidence primitive,
// not a live CMS removal permission; seven hours exceeds both capabilities.
export const MIN_ORIGINAL_AGE = 7 * 60 * 60 * 1000;
export function originalBlockers(media: ManagedOriginal, now = Date.now()) {
  const reasons: string[] = [];
  const uuid = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
  if (!media.verified || !/^[a-f0-9]{64}$/.test(media.sha256) || !Number.isSafeInteger(media.bytes) || media.bytes < 1 || media.bytes > 100 * 1024 ** 2) reasons.push("Original verification is missing or outside the native upload limit.");
  if (media.prefix !== "journal-native" || !uuid.test(media.objectKey) || media.uploadIdentity !== media.objectKey ||
      !/^[a-z0-9][a-z0-9._ -]{0,199}\.(jpe?g|png|webp|mp3|ogg|wav)$/i.test(media.filename) ||
      MEDIA_FORMATS[media.filename.split(".").pop()!.toLowerCase()]?.contentType !== media.mime) reasons.push("Ownership or derivative lineage is unsupported. Operator imports, video/adaptive bundles and unfamiliar paths require separate reconciliation.");
  const created = Date.parse(media.createdAt);
  if (!Number.isFinite(created) || now - created < MIN_ORIGINAL_AGE) reasons.push("Wait at least seven hours after upload so native PUT capabilities and six-hour registration receipts have expired.");
  return reasons;
}

export async function inspectDeletion(repository: DeletionRepository, storage: DeletionStorage, id: string) {
  const { media, blockers } = await repository.inspect(id);
  const reasons = [...blockers, ...originalBlockers(media)];
  if (reasons.length) return { filename: media.filename, blockers: reasons, manifest: null };
  const object = await storage.inspect(media);
  if (object.key !== `${media.prefix}/${media.objectKey}/${media.filename}` || object.sha256 !== media.sha256 || object.bytes !== media.bytes || !object.etag) throw new Error("Stored original identity does not match the verified upload.");
  return { filename: media.filename, blockers: [], manifest: { media, object } };
}

export function manifestDigest(manifest: DeletionManifest) { return digest(manifest); }

// Durable reservation MUST commit before touching storage. Never auto-retry an
// unknown storage result. A failed operation retains both the record and intent,
// blocking reuse until an operator reconciles it; no pretend DB/R2 transaction.
export async function deleteUnusedOriginal(repository: DeletionRepository, storage: DeletionStorage, manifest: DeletionManifest, actor: string) {
  await repository.reserve(manifest, actor);
  await storage.remove(manifest.object);
  if (!await storage.absent(manifest.object)) throw new Error("Storage absence could not be verified; deletion needs reconciliation.");
  await repository.objectsRemoved(manifest.media.id);
  await repository.finish(manifest);
}

export async function hashOriginal(source: AsyncIterable<Uint8Array>, maximum: number) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const part of source) {
    bytes += part.length;
    if (bytes > maximum) throw new Error("Stored original exceeds its verified size.");
    hash.update(part);
  }
  return { bytes, sha256: hash.digest("hex") };
}
