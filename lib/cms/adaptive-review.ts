import { CmsError, getPool } from "./database";
import { effectiveVideoSource } from "../media/youtube";
import { ADAPTIVE_PILOT_GATES, reviewAdaptiveMetadata } from "../media/adaptive-pilot";
import { adaptiveReviewEnabled, adaptiveUuid, adaptiveVideoIdentity, isPublishedAdaptiveFilm, readAdaptiveMedia, readAdaptiveVideo, type AdaptiveDatabase } from "../media/adaptive-publication";

// The caller owns authentication and private/no-store HTTP routing. This helper
// reads only saved MAIN metadata; it never signs or reads original bytes.
export async function readAdaptiveReview(database: AdaptiveDatabase, id: string, now = Date.now()) {
  if (!adaptiveReviewEnabled()) throw new CmsError("Project review is not enabled.", 404);
  if (!adaptiveUuid(id)) throw new CmsError("Select a saved Video.", 400);
  const checkedAt = new Date(now).toISOString();
  const base = {
    checkedAt, scope: "authenticated-metadata-only", runtimeEnabled: false, publicationAuthorized: false,
    eligibleForDerivativeReview: false, requiredGates: [...ADAPTIVE_PILOT_GATES],
  } as const;
  const denied = (reason: string) => ({ ...base, eligibleForMetadataReview: false, denials: [reason], evidence: null });
  const signal = AbortSignal.timeout(15_000);
  try {
    const video = await readAdaptiveVideo(database, id, signal);
    if (!video || video.id !== id || video._status !== "published") return denied("project-not-published");
    if (effectiveVideoSource(video.videoSource, Boolean(video.film)) !== "upload") return denied("primary-source-not-upload");
    const film = video.film;
    if (!adaptiveUuid(film)) return denied("exact-primary-selection-mismatch");
    if (!isPublishedAdaptiveFilm(video, id, film)) return denied("original-metadata-unavailable");
    const media = await readAdaptiveMedia(database, film, signal);
    if (!media || media.id !== film) return denied("original-metadata-unavailable");
    const latest = await readAdaptiveVideo(database, id, signal);
    if (!isPublishedAdaptiveFilm(latest, id, film) || adaptiveVideoIdentity(latest) !== adaptiveVideoIdentity(video) ||
        !adaptiveReviewEnabled()) return denied("original-metadata-unavailable");
    try {
      return { ...base, ...reviewAdaptiveMetadata({
        version: 1, site: "arnaudbelec", selectedVideoId: id, selectedFilmMediaId: film,
        snapshot: {
          readMode: "published-main", capturedAt: checkedAt, cmsEnabled: true, siteExpansionEnabled: true,
          bucket: "arnaudbelec-staging",
          video: { id, _status: video._status, videoSource: video.videoSource ?? null, film, editRevision: video.editRevision },
          media: {
            id: film, filename: media.filename, mimeType: media.mimeType, filesize: media.filesize,
            verified: media.verified, sha256: media.sha256 ?? null, prefix: media.prefix,
            _objectKey: media._objectKey, uploadIdentity: media.uploadIdentity,
          },
        },
      }, now) };
    } catch { return denied("original-metadata-invalid"); }
  } catch {
    throw new CmsError("Metadata review is unavailable. Reload and retry.", 503);
  }
}

export type AdaptiveReviewReport = Awaited<ReturnType<typeof readAdaptiveReview>>;
export async function adaptiveReview(id: string): Promise<unknown> {
  // Check flags and input before constructing a pool or reading configuration.
  if (!adaptiveReviewEnabled()) throw new CmsError("Project review is not enabled.", 404);
  if (!adaptiveUuid(id)) throw new CmsError("Select a saved Video.", 400);
  try { return await readAdaptiveReview(getPool(), id); }
  catch (error) {
    if (error instanceof CmsError) throw error;
    throw new CmsError("Metadata review is unavailable. Reload and retry.", 503);
  }
}
