import type { PoolClient } from "pg";
import { CmsError } from "./database";
import type { Doc } from "./model";
import { validateContent } from "./content";
import { sharedAssetId } from "../dextery-media/placements";
import { canonicalYoutubeUrl, effectiveVideoSource, youtubeVideoId } from "../media/youtube";
import { documentFields, paletteFields, textField } from "./posts";
import { mediaId, validateSiteMedia, type MediaUse } from "./site-access";

export function referenceField(value: unknown, field: string): string | null {
  if (value == null || value === "") return null;
  const id = mediaId(value);
  if (!id) throw new CmsError(`Select verified media for ${field}.`, 400);
  return id;
}
function referenceList(value: unknown, field: string): string[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 10000) throw new CmsError(`Select at most 10000 images for ${field}.`, 400);
  return value.map(value => {
    const id = referenceField(value, field);
    if (!id) throw new CmsError(`Select verified media for ${field}.`, 400);
    return id;
  });
}

export function projectMediaUses(data: Doc, collection?: "videos" | "fashion-projects"): MediaUse[] {
  const uses: MediaUse[] = [];
  for (const [field, kind] of [["cover", "image"], ["film", "video"], ["gallery", "image"], ["turntableFrames", "image"]] as const) {
    if (field === "film" && collection === "fashion-projects" && data.sharedFilm) continue;
    if (field === "film" && collection !== "fashion-projects" && effectiveVideoSource(data.videoSource, Boolean(data.film)) !== "upload") continue;
    const values = field === "gallery" || field === "turntableFrames" ? referenceList(data[field], field) : [referenceField(data[field], field)];
    for (const id of values) if (id) uses.push({ id, kind });
  }
  if (data.body != null) uses.push(...validateContent(data.body).mediaReferences.map(id => ({ id })));
  return uses;
}

export async function validateProject(db: PoolClient, kind: "videos" | "fashion-projects", data: Doc, publishing: boolean): Promise<Doc> {
  const doc = documentFields(data, publishing, "project");
  doc.cover = referenceField(data.cover, "cover");
  // Retain inactive film selections without granting public media access.
  doc.film = referenceField(data.film, "film");
  doc.sharedFilm = data.sharedFilm == null ? null : sharedAssetId(data.sharedFilm);
  if (data.sharedFilm != null && !doc.sharedFilm) throw new CmsError("Choose a film from the shared library.", 400);
  doc.gallery = referenceList(data.gallery, "gallery");
  doc.turntableFrames = referenceList(data.turntableFrames, "turntableFrames");
  doc.credits = textField(data.credits, "Credits", 5000);
  doc.year = textField(data.year, "Year", 20);
  if (kind === "fashion-projects") doc.palette = paletteFields(data.palette, publishing);
  else {
    if (data.videoSource != null && (typeof data.videoSource !== "string" || !["upload", "shared", "youtube", "none"].includes(data.videoSource))) throw new CmsError("Choose a primary video source.", 400);
    doc.videoSource = effectiveVideoSource(data.videoSource, Boolean(doc.film));
    const youtubeUrl = textField(data.youtubeUrl, "YouTube URL", 2048);
    doc.youtubeUrl = canonicalYoutubeUrl(youtubeUrl) ?? youtubeUrl;
    if (publishing && doc.videoSource === "upload" && !doc.film) throw new CmsError("Select a verified primary film before publishing.", 400);
    if (publishing && doc.videoSource === "shared" && !doc.sharedFilm) throw new CmsError("Choose a shared primary film before publishing.", 400);
    if (publishing && doc.videoSource === "youtube" && !youtubeVideoId(doc.youtubeUrl)) throw new CmsError("Enter a valid YouTube URL or video ID before publishing.", 400);
  }
  const uses = projectMediaUses(doc, kind);
  doc.mediaReferences = await validateSiteMedia(db, uses, publishing);
  const content = doc.body == null ? null : validateContent(doc.body);
  const hasShared = (kind === "fashion-projects" || doc.videoSource === "shared") && doc.sharedFilm || content?.sharedSelections.length;
  const hasYoutube = kind === "videos" && doc.videoSource === "youtube" && youtubeVideoId(doc.youtubeUrl);
  if (publishing && !uses.length && !content?.hasText && !hasYoutube && !hasShared) throw new CmsError("Add text or verified media before publishing.", 400);
  return doc;
}
