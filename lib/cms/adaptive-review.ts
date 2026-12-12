import { APIError, type PayloadRequest } from "payload";
import { isCmsUser } from "./auth";
import { cmsEnabled } from "./session";
import { mediaId, siteExpansionEnabled } from "./site-access";
import { effectiveVideoSource } from "../media/youtube";
import { ADAPTIVE_PILOT_GATES, reviewAdaptiveMetadata } from "../media/adaptive-pilot";

const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization", "X-Content-Type-Options": "nosniff" };

export async function getAdaptiveReview(req: PayloadRequest, id: unknown, now = Date.now()) {
  if (!isCmsUser(req.user)) throw new APIError("Sign in to Arnaud’s admin.", 403);
  if (!cmsEnabled() || !siteExpansionEnabled()) throw new APIError("Project review is not enabled.", 404);
  if (!uuid(id)) throw new APIError("Select a saved Video.", 400);
  const checkedAt = new Date(now).toISOString();
  const base = {
    checkedAt, scope: "authenticated-metadata-only", runtimeEnabled: false, publicationAuthorized: false,
    eligibleForDerivativeReview: false, requiredGates: [...ADAPTIVE_PILOT_GATES],
  } as const;
  const denied = (reason: string) => ({ ...base, eligibleForMetadataReview: false, denials: [reason], evidence: null });
  // Never read latest draft, versions or the form's unsaved relationship.
  const video = await req.payload.findByID({
    collection: "videos", id, draft: false, depth: 0, overrideAccess: false, req, disableErrors: true,
    select: { _status: true, videoSource: true, film: true, editRevision: true },
  });
  if (!video || video.id !== id || video._status !== "published") return denied("project-not-published");
  if (effectiveVideoSource(video.videoSource, Boolean(video.film)) !== "upload") return denied("primary-source-not-upload");
  const film = mediaId(video.film);
  if (!uuid(film)) return denied("exact-primary-selection-mismatch");
  const media = await req.payload.findByID({
    collection: "media", id: film, depth: 0, overrideAccess: false, req, disableErrors: true, showHiddenFields: true,
    select: { filename: true, mimeType: true, filesize: true, verified: true, sha256: true, prefix: true, _objectKey: true, uploadIdentity: true },
  });
  if (!media || media.id !== film) return denied("original-metadata-unavailable");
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
  } catch {
    return denied("original-metadata-invalid");
  }
}

export type AdaptiveReviewReport = Awaited<ReturnType<typeof getAdaptiveReview>>;
export async function adaptiveReviewEndpoint(req: PayloadRequest) {
  try {
    return Response.json(await getAdaptiveReview(req, req.routeParams?.id), { headers });
  } catch (error) {
    const status = error instanceof APIError ? error.status : 503;
    return Response.json({ error: status === 403 ? "Sign in to Arnaud’s admin." : "Metadata review is unavailable. Reload and retry." }, { status, headers });
  }
}
