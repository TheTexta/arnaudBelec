import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListMultipartUploadsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { r2Config } from "../photographs/storage.mjs";
import { hashOriginal, type DeletionStorage } from "./media-deletion-core";
import { digest } from "./reset";

export function deletionStorage(): DeletionStorage {
  const config = r2Config();
  const client = new S3Client({
    endpoint: config.endpoint, credentials: config.credentials, region: "auto", forcePathStyle: true, maxAttempts: 1,
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  });
  const Bucket = config.staging;
  const scope = digest([config.endpoint, Bucket]);
  const options = () => ({ abortSignal: AbortSignal.timeout(60_000) });
  return {
    close: () => client.destroy(),
    async inspect(media) {
      const Prefix = `journal-native/${media.objectKey}/`;
      const Key = `${Prefix}${media.filename}`;
      // Current native image/audio uploads have no generated sizes. An extra
      // object or any multipart/partial inventory is not deletion authority.
      const list = await client.send(new ListObjectsV2Command({ Bucket, Prefix, MaxKeys: 2 }), options());
      const multipart = await client.send(new ListMultipartUploadsCommand({ Bucket, Prefix, MaxUploads: 1 }), options());
      if (list.IsTruncated !== false || list.Contents?.length !== 1 || list.Contents[0].Key !== Key || multipart.IsTruncated !== false || multipart.Uploads?.length) throw new Error("Derivative inventory or active upload evidence is incomplete; no files were removed.");
      const head = await client.send(new HeadObjectCommand({ Bucket, Key }), options());
      if (!head.ETag || !/^"[^"\r\n]+"$/.test(head.ETag) || head.ContentLength !== media.bytes || head.ContentType !== media.mime) throw new Error("Stored original metadata changed.");
      const object = await client.send(new GetObjectCommand({ Bucket, Key, IfMatch: head.ETag }), options());
      if (!object.Body || !(Symbol.asyncIterator in object.Body)) throw new Error("Original verification is unavailable.");
      const hash = await hashOriginal(object.Body as AsyncIterable<Uint8Array>, media.bytes);
      return { scope, key: Key, etag: head.ETag, ...hash };
    },
    async remove(object) {
      if (object.scope !== scope) throw new Error("Storage target changed.");
      await client.send(new DeleteObjectCommand({ Bucket, Key: object.key, IfMatch: object.etag }), options());
    },
    async absent(object) {
      if (object.scope !== scope) throw new Error("Storage target changed.");
      try { await client.send(new HeadObjectCommand({ Bucket, Key: object.key }), options()); return false; }
      catch (error) {
        const failure = error as { name?: string; $metadata?: { httpStatusCode?: number } };
        if (failure?.$metadata?.httpStatusCode === 404 && (failure.name === "NotFound" || failure.name === "NoSuchKey")) return true;
        throw error;
      }
    },
  };
}
