import { reviewAdaptiveMetadata, type AdaptivePilotInput } from "./adaptive-pilot";
import { parseAdaptiveReceipt, validateAdaptivePlaylist } from "./adaptive-delivery";
import { adaptiveUuid, adaptiveVideoIdentity, isPublishedAdaptiveFilm, readAdaptiveMedia, readAdaptiveVideo, type AdaptiveDatabase } from "./adaptive-publication";

type Selection = { videoId: string; mediaId: string; signal?: AbortSignal };

// Exact compatible authority for the shared existing-source adapter, owned by
// this app. No user/admin context, source reader, R2 SDK, encoding or publication.
export function createPublicationAuthority({ database, enabled }: { database: AdaptiveDatabase; enabled: () => boolean }) {
  return {
    parseAdaptiveReceipt, validateAdaptivePlaylist,
    async readCurrentPublication({ videoId, mediaId, signal }: Selection): Promise<AdaptivePilotInput | null> {
      if (!adaptiveUuid(videoId) || !adaptiveUuid(mediaId) || signal?.aborted || enabled() !== true) return null;
      const scoped = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(15_000)]);
      try {
        const video = await readAdaptiveVideo(database, videoId, scoped);
        if (!isPublishedAdaptiveFilm(video, videoId, mediaId) || !video ||
            !Number.isSafeInteger(video.editRevision) || Number(video.editRevision) < 0) return null;
        // Never read protected original identity until the current published
        // primary, saved mediaReferences and verified Media have all passed.
        const media = await readAdaptiveMedia(database, mediaId, scoped);
        if (media?.id !== mediaId) return null;
        const latest = await readAdaptiveVideo(database, videoId, scoped);
        if (!isPublishedAdaptiveFilm(latest, videoId, mediaId) || adaptiveVideoIdentity(latest) !== adaptiveVideoIdentity(video) ||
            enabled() !== true || scoped.aborted) return null;
        // Timestamp only after the fresh queries. Never cache publication grants.
        const capturedAt = new Date().toISOString();
        return reviewAdaptiveMetadata({
          version: 1, site: "arnaudbelec", selectedVideoId: videoId, selectedFilmMediaId: mediaId,
          snapshot: {
            readMode: "published-main", capturedAt, cmsEnabled: true, siteExpansionEnabled: true, bucket: "arnaudbelec-staging",
            video: { id: videoId, _status: video._status, videoSource: video.videoSource || null, film: mediaId, editRevision: video.editRevision },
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
