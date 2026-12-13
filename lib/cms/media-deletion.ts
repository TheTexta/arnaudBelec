import { MEDIA_HEADERS } from "./media-core";

// File deletion is deliberately unavailable in the custom CMS, regardless of a
// retained legacy environment flag. Independent operator primitives are not an
// HTTP permission or an automatic cleanup path.
export function mediaDeletionReview() {
  return Response.json({ eligible: false, filename: "", blockers: ["File deletion is disabled."], plan: null }, { headers: MEDIA_HEADERS });
}
export function mediaDeleteUnused() {
  return Response.json({ error: "File deletion is disabled. Originals and saved history are retained." }, { status: 403, headers: MEDIA_HEADERS });
}
