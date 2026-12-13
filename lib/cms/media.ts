import { CmsError, getPool } from "./database";
import { accessToken, cmsEnabled, verifyToken } from "./session";
import { createMediaService } from "./media-service";
import { privateMediaStorage } from "./media-storage";
import { MEDIA_HEADERS, MediaError } from "./media-core";

export { JOURNAL_PREFIX } from "./media-core";
export { verifyOriginal } from "./media-storage";

function service() {
  return createMediaService({
    db: getPool(),
    storage: privateMediaStorage,
    editor: async request => (await verifyToken(accessToken(request.headers)))?.id ?? null,
  });
}
function unavailable(error: unknown) {
  return Response.json({ error: error instanceof MediaError || error instanceof CmsError
    ? error.message : "Media is temporarily unavailable." },
  { status: error instanceof MediaError || error instanceof CmsError ? error.status : 503, headers: MEDIA_HEADERS });
}
export async function handleMedia(request: Request, segments: string[]): Promise<Response> {
  if (!cmsEnabled()) return new Response(null, { status: 404, headers: MEDIA_HEADERS });
  try { return await service().handleMedia(request, segments); } catch (error) { return unavailable(error); }
}
export async function getMedia(ids: string[], scope: "live" | "edit"): Promise<Record<string, unknown>[]> {
  if (!cmsEnabled() || !ids.length) return [];
  return service().getMedia(ids, scope);
}
export async function serveMediaFile(request: Request, filename: string): Promise<Response> {
  if (!cmsEnabled()) return new Response(null, { status: 404, headers: MEDIA_HEADERS });
  try { return await service().serveMediaFile(request, filename); } catch (error) { return unavailable(error); }
}
export async function serveMediaById(request: Request, id: string): Promise<Response> {
  if (!cmsEnabled()) return new Response(null, { status: 404, headers: MEDIA_HEADERS });
  try { return await service().serveMediaById(request, id); } catch (error) { return unavailable(error); }
}
