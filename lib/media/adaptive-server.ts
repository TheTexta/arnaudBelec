import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getPool } from "../cms/database";
import { r2Config } from "../photographs/storage.mjs";
import { adaptiveConfig, type AdaptiveConfig } from "./adaptive-config";
import { createAdaptiveHandler, type AdaptiveObject, type AdaptiveParams } from "./adaptive-delivery";
import { adaptiveUuid, adaptiveVideoIdentity, isPublishedAdaptiveFilm, readAdaptiveChecksum, readAdaptiveVideo, type AdaptiveDatabase } from "./adaptive-publication";

export async function readCurrentAdaptiveSource(database: AdaptiveDatabase, config: AdaptiveConfig, signal = AbortSignal.timeout(15_000)) {
  // Public access, published MAIN only. A logged-in preview/draft and a retained
  // inactive film cannot authorize adaptive playback.
  if (!adaptiveUuid(config.videoId) || !adaptiveUuid(config.mediaId) || signal.aborted) return null;
  const project = await readAdaptiveVideo(database, config.videoId, signal);
  if (!isPublishedAdaptiveFilm(project, config.videoId, config.mediaId)) return null;
  // sha256 is intentionally administrator-only in public Media DTOs. This
  // narrow server metadata read follows the current public/active-film gate;
  // it never signs, reads or serializes original bytes/keys or invents a user.
  const media = await readAdaptiveChecksum(database, config.mediaId, signal);
  if (!media || media.id !== config.mediaId || media.verified !== true || media.mimeType !== "video/mp4" ||
      typeof media.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(media.sha256) || !Number.isSafeInteger(media.filesize) ||
      Number(media.filesize) < 1 || Number(media.filesize) > 8 * 1024 ** 3) return null;
  const latest = await readAdaptiveVideo(database, config.videoId, signal);
  if (!isPublishedAdaptiveFilm(latest, config.videoId, config.mediaId) || adaptiveVideoIdentity(latest) !== adaptiveVideoIdentity(project)) return null;
  return { sha256: media.sha256, bytes: media.filesize as number };
}

export async function serveAdaptive(request: Request, params: AdaptiveParams) {
  // Disabled requests do not initialize Postgres, read credentials or construct
  // an SDK client. read() is invoked only AFTER the publication gate.
  if (!adaptiveConfig()) return createAdaptiveHandler({
    env: process.env, getSource: async () => null, read: async () => { throw new Error("Disabled."); },
  })(request, params);
  let client: S3Client | undefined;
  try {
    return await createAdaptiveHandler({
      env: process.env, getSource: async config => readCurrentAdaptiveSource(getPool(), config, AbortSignal.any([request.signal, AbortSignal.timeout(15_000)])),
      read: async (key, signal): Promise<AdaptiveObject> => {
        const config = r2Config();
        client ??= new S3Client({
          endpoint: config.endpoint, region: "auto", forcePathStyle: true, credentials: config.credentials, maxAttempts: 1,
          requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
        });
        const object = await client.send(new GetObjectCommand({ Bucket: "arnaudbelec-staging", Key: key }), { abortSignal: signal });
        if (!object.Body || !(Symbol.asyncIterator in object.Body)) throw new Error("Missing private body.");
        const body = object.Body as AsyncIterable<Uint8Array> & { destroy?: () => void };
        return { size: object.ContentLength ?? 0, contentType: object.ContentType, body, cancel: () => body.destroy?.() };
      },
    })(request, params);
  } finally { client?.destroy(); }
}
