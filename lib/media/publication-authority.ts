import type { Payload } from "payload";
import { reviewAdaptiveMetadata, type AdaptivePilotInput } from "./adaptive-pilot";
import { parseAdaptiveReceipt, validateAdaptivePlaylist } from "./adaptive-delivery";

type Selection = { videoId: string; mediaId: string; signal?: AbortSignal };
const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const projectIdentity = (value: Record<string, unknown> | null) => JSON.stringify([
  value?.id, value?._status, value?.videoSource || null,
  typeof value?.film === "string" ? value.film : (value?.film as { id?: string } | undefined)?.id,
]);

// Exact compatible authority for the shared existing-source adapter, owned by
// this app. No user/admin context, source reader, R2 SDK, encoding or publication.
export function createPublicationAuthority({ cms, enabled }: { cms: Pick<Payload, "findByID">; enabled: () => boolean }) {
  return {
    parseAdaptiveReceipt, validateAdaptivePlaylist,
    async readCurrentPublication({ videoId, mediaId, signal }: Selection): Promise<AdaptivePilotInput | null> {
      if (!uuid(videoId) || !uuid(mediaId) || signal?.aborted || enabled() !== true) return null;
      const scoped = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(15_000)]);
      const read = async (query: Parameters<Payload["findByID"]>[0]) => {
        scoped.throwIfAborted();
        let abort: () => void = () => {};
        try {
          const stopped = new Promise<never>((_, reject) => {
            abort = () => reject(new Error("Publication metadata read stopped."));
            scoped.addEventListener("abort", abort, { once: true });
          });
          return await Promise.race([cms.findByID(query), stopped]) as unknown as Record<string, unknown> | null;
        } finally { scoped.removeEventListener("abort", abort); }
      };
      try {
        const query = {
          collection: "videos" as const, id: videoId, draft: false, depth: 0, overrideAccess: false,
          user: null, disableErrors: true, select: { _status: true, videoSource: true, film: true } as const,
        };
        const video = await read(query);
        const film = typeof video?.film === "string" ? video.film : (video?.film as { id?: unknown } | undefined)?.id;
        if (video?.id !== videoId || video._status !== "published" || film !== mediaId || ![null, undefined, "", "upload"].some(source => source === video.videoSource)) return null;
        const accessible = await read({
          collection: "media", id: mediaId, draft: false, depth: 0, overrideAccess: false, user: null,
          disableErrors: true, select: { verified: true },
        });
        if (accessible?.id !== mediaId || accessible.verified !== true) return null;
        // editRevision is intentionally administrator-only here. A public
        // select cannot reveal it. Read only this protected scalar after BOTH
        // public gates, then compare it again after the metadata/public recheck.
        const revisionQuery = {
          collection: "videos" as const, id: videoId, draft: false, depth: 0, overrideAccess: true,
          user: null, disableErrors: true, select: { editRevision: true } as const,
        };
        const revision = await read(revisionQuery);
        if (revision?.id !== videoId || !Number.isSafeInteger(revision.editRevision) || Number(revision.editRevision) < 0) return null;
        const media = await read({
          collection: "media", id: mediaId, draft: false, depth: 0, overrideAccess: true, user: null,
          disableErrors: true, showHiddenFields: true,
          select: { filename: true, mimeType: true, filesize: true, verified: true, sha256: true, prefix: true, _objectKey: true, uploadIdentity: true },
        });
        if (media?.id !== mediaId) return null;
        const latest = await read(query);
        if (projectIdentity(latest) !== projectIdentity(video)) return null;
        const latestRevision = await read(revisionQuery);
        if (latestRevision?.id !== videoId || latestRevision.editRevision !== revision.editRevision || enabled() !== true || scoped.aborted) return null;
        // Timestamp only after the fresh queries. Never cache publication grants.
        const capturedAt = new Date().toISOString();
        return reviewAdaptiveMetadata({
          version: 1, site: "arnaudbelec", selectedVideoId: videoId, selectedFilmMediaId: mediaId,
          snapshot: {
            readMode: "published-main", capturedAt, cmsEnabled: true, siteExpansionEnabled: true, bucket: "arnaudbelec-staging",
            video: { id: videoId, _status: video._status, videoSource: video.videoSource || null, film, editRevision: revision.editRevision },
            media: Object.fromEntries(["id", "filename", "mimeType", "filesize", "verified", "sha256", "prefix", "_objectKey", "uploadIdentity"].map(key => [key, media[key]])),
          },
        }).evidence;
      } catch {
        // Missing/changed records, invalid immutable metadata, cancellation and
        // driver failures return no authority; never log private errors/keys.
        return null;
      }
    },
  };
}
