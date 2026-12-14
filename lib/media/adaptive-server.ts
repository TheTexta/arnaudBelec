import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { Payload } from "payload";
import { getCms } from "../cms/client";
import { r2Config } from "../photographs/storage.mjs";
import { effectiveVideoSource } from "./youtube";
import { adaptiveConfig, type AdaptiveConfig } from "./adaptive-config";
import { createAdaptiveHandler, type AdaptiveObject, type AdaptiveParams } from "./adaptive-delivery";

export async function readCurrentAdaptiveSource(cms: Pick<Payload, "findByID">, config: AdaptiveConfig) {
  // Public access, published MAIN only. A logged-in preview/draft and a retained
  // inactive film cannot authorize adaptive playback.
  const project = await cms.findByID({
    collection: "videos", id: config.videoId, draft: false, depth: 0, overrideAccess: false, user: null,
    disableErrors: true, select: { _status: true, videoSource: true, film: true },
  });
  const film = typeof project?.film === "string" ? project.film : project?.film?.id;
  if (!project || project.id !== config.videoId || project._status !== "published" || film !== config.mediaId ||
      effectiveVideoSource(project.videoSource, Boolean(project.film)) !== "upload") return null;
  const accessible = await cms.findByID({
    collection: "media", id: config.mediaId, depth: 0, overrideAccess: false, user: null, disableErrors: true,
    select: { verified: true },
  });
  if (!accessible || accessible.id !== config.mediaId || accessible.verified !== true) return null;
  // sha256 is intentionally administrator-only in public Media DTOs. This
  // narrow server metadata read follows the current public/active-film gate;
  // it never signs, reads or serializes original bytes/keys or invents a user.
  const media = await cms.findByID({
    collection: "media", id: config.mediaId, depth: 0, overrideAccess: true, disableErrors: true,
    select: { verified: true, sha256: true, filesize: true, mimeType: true },
  });
  if (!media || media.id !== config.mediaId || media.verified !== true || media.mimeType !== "video/mp4" ||
      !/^[a-f0-9]{64}$/.test(media.sha256 ?? "") || !Number.isSafeInteger(media.filesize) ||
      Number(media.filesize) < 1 || Number(media.filesize) > 8 * 1024 ** 3) return null;
  return { sha256: media.sha256!, bytes: media.filesize! };
}

export async function serveAdaptive(request: Request, params: AdaptiveParams) {
  // Disabled requests do not initialize Payload, read credentials or construct
  // an SDK client. read() is invoked only AFTER the publication gate.
  if (!adaptiveConfig()) return createAdaptiveHandler({
    env: process.env, getSource: async () => null, read: async () => { throw new Error("Disabled."); },
  })(request, params);
  let client: S3Client | undefined;
  try {
    return await createAdaptiveHandler({
      env: process.env, getSource: async config => readCurrentAdaptiveSource(await getCms(), config),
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
