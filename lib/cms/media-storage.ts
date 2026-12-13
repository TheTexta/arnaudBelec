import { createHash } from "node:crypto";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";
import { MAX_MEDIA_BYTES, validateMedia } from "../blog/media";
import { r2Config } from "../photographs/storage.mjs";
import { MediaError } from "./media-core";

export const canonicalMime = (mime?: string) => {
  const type = mime?.split(";")[0].trim().toLowerCase();
  return type === "audio/x-wav" || type === "audio/wave" ? "audio/wav" : type === "audio/opus" ? "audio/ogg" : type;
};

export async function verifyOriginal(source: AsyncIterable<Uint8Array>, claimedSize: number, filename: string, mimeType: string) {
  let format;
  try { format = validateMedia({ filename, size: claimedSize }); }
  catch (error) { throw new MediaError((error as Error).message, 400); }
  const digest = createHash("sha256");
  let size = 0;
  let prefix = Buffer.alloc(0);
  for await (const bytes of source) {
    size += bytes.length;
    if (size > MAX_MEDIA_BYTES) throw new MediaError("Media must not exceed 100 MiB.", 400);
    digest.update(bytes);
    if (prefix.length < 1024 * 1024) prefix = Buffer.concat([prefix, bytes.subarray(0, 1024 * 1024 - prefix.length)]);
  }
  const detected = await fileTypeFromBuffer(prefix).catch(() => undefined);
  if (!size || size !== claimedSize || canonicalMime(mimeType) !== format.contentType ||
    canonicalMime(detected?.mime) !== format.contentType) {
    throw new MediaError("The uploaded bytes, size or format do not match the selected file.", 400);
  }
  let width: number | null = null, height: number | null = null;
  if (format.contentType.startsWith("image/")) {
    try {
      // Read dimensions from a bounded header, never accumulate an entire
      // original in memory. A long metadata preamble may leave dimensions null.
      const metadata = await sharp(prefix, { limitInputPixels: 100_000_000 }).metadata();
      width = metadata.width ?? null; height = metadata.height ?? null;
    } catch { /* Dimensions are optional; byte format, length and hash are not. */ }
  }
  return { sha256: digest.digest("hex"), size, mimeType: format.contentType, width, height };
}

export type UploadFile = { filename: string; size: number; mimeType: string };
export type UploadObservation = Awaited<ReturnType<typeof verifyOriginal>>;
export interface MediaStorage {
  scope: string;
  signPut(key: string, file: UploadFile): Promise<{ url: string; headers: Record<string, string> }>;
  verify(key: string, file: UploadFile): Promise<UploadObservation>;
  signGet(key: string): Promise<string>;
  close?(): void;
}

export function privateMediaStorage(env: NodeJS.ProcessEnv = process.env): MediaStorage {
  const config = r2Config(env);
  const client = new S3Client({
    endpoint: config.endpoint, credentials: config.credentials, region: "auto",
    forcePathStyle: true, maxAttempts: 1,
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  });
  const Bucket = config.staging;
  const scope = createHash("sha256").update(JSON.stringify([config.endpoint, Bucket])).digest("hex");
  const options = () => ({ abortSignal: AbortSignal.timeout(240_000) });
  return {
    scope,
    close: () => client.destroy(),
    async signPut(Key, file) {
      const headers = { "Content-Type": file.mimeType, "Cache-Control": "private, no-store", "If-None-Match": "*" };
      const url = await getSignedUrl(client, new PutObjectCommand({
        Bucket, Key, ContentType: file.mimeType, ContentLength: file.size,
        CacheControl: headers["Cache-Control"], IfNoneMatch: "*",
      }), { expiresIn: 600, signableHeaders: new Set(["content-type", "content-length", "cache-control", "if-none-match"]) });
      return { url, headers };
    },
    async verify(Key, file) {
      const head = await client.send(new HeadObjectCommand({ Bucket, Key }), options());
      if (!head.ETag || !/^"[^"\r\n]+"$/.test(head.ETag) || head.ContentLength !== file.size ||
        canonicalMime(head.ContentType) !== file.mimeType || head.CacheControl !== "private, no-store") {
        throw new MediaError("The stored original does not match its upload receipt.", 409);
      }
      const object = await client.send(new GetObjectCommand({ Bucket, Key, IfMatch: head.ETag }), options());
      if (!object.Body || !(Symbol.asyncIterator in object.Body)) throw new MediaError("Original verification is unavailable. Retry verification; do not upload again.", 503);
      return verifyOriginal(object.Body as AsyncIterable<Uint8Array>, file.size, file.filename, file.mimeType);
    },
    signGet: Key => getSignedUrl(client, new GetObjectCommand({
      Bucket, Key, ResponseCacheControl: "private, no-store",
      ResponseContentDisposition: "inline",
    }), { expiresIn: 60 }),
  };
}
