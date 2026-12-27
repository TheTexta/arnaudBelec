import { localPreview } from "./local-preview";
import { cache } from "react";
import { projectCollections, siteExpansionEnabled } from "../cms/site-access";
import { defaultSiteSettings, type ProjectKind, type PublicProject, type SiteSettings } from "./types";
import { HOME_SECTIONS, defaultHomepage, homePalette } from "./homepage";
import { pagePalette } from "./page-palette";
import { withPublicIntro } from "./public-intro";
import { effectiveVideoSource, youtubeVideoId } from "../media/youtube";
import { sharedPlayback } from "../dextery-media/placements";
import { adaptiveConfig, adaptiveMasterUrl } from "../media/adaptive-config";
import { hydrateDocuments, object, publicBody, relationshipId, sortPublished, text, toPublicMedia, validSlug, type ContentScope } from "./content";
export { toPublicMedia } from "./content";

const mediaList = (value: unknown, scope: ContentScope) => Array.isArray(value) ? value.flatMap(item => { const media = toPublicMedia(item, scope); return media ? [media] : []; }) : [];

export function toPublicProject(value: unknown, kind: ProjectKind, scope: ContentScope = "live"): PublicProject {
  const raw = object(value);
  const source = effectiveVideoSource(raw.videoSource, Boolean(raw.film));
  const selectedShared = kind === "video" ? source === "shared" : Boolean(raw.sharedFilm);
  const film = !selectedShared && (kind !== "video" || source === "upload") ? toPublicMedia(raw.film, scope) : null;
  const shared = selectedShared ? sharedPlayback(raw.sharedPlayback, scope === "edit") : null;
  const adaptive = scope === "live" && kind === "video" && raw._status === "published" && source === "upload" && film?.mimeType === "video/mp4" ? adaptiveConfig() : null;
  return {
    id: text(raw.id), kind, title: text(raw.title), slug: text(raw.slug), excerpt: text(raw.excerpt),
    body: publicBody(raw.body, scope),
    cover: toPublicMedia(raw.cover, scope), film,
    ...(selectedShared ? { sharedPlayback: shared } : {}),
    ...(adaptive && raw.id === adaptive.videoId && film?.id === adaptive.mediaId ? { adaptivePlayback: adaptiveMasterUrl(adaptive) } : {}),
    videoSource: kind === "video" ? source : "none", youtubeId: kind === "video" && source === "youtube" ? youtubeVideoId(raw.youtubeUrl) : null,
    palette: kind === "fashion" ? pagePalette(raw.palette) : null,
    gallery: mediaList(raw.gallery, scope), turntableFrames: mediaList(raw.turntableFrames, scope),
    credits: text(raw.credits), year: text(raw.year), firstPublishedAt: text(raw.firstPublishedAt) || null,
  };
}

// All public CMS caches live only for one React server render. Persisting these
// populated documents would also persist publication/media access decisions.
const readPublicProjects = cache(async (kind: ProjectKind, selectedVideoIdsKey: string, requestedSlug?: string): Promise<PublicProject[]> => {
  const selectedVideoIds: string[] = JSON.parse(selectedVideoIdsKey);
  const preview = await localPreview();
  if (preview) return preview.projects.filter(project => project.kind === kind);
  if (!siteExpansionEnabled()) return [];
  const { readDocuments } = await import("../cms/store");
  const documents = sortPublished(await readDocuments(projectCollections[kind], "live"));
  const selected = new Set(kind === "video" ? selectedVideoIds.slice(0, 101) : []);
  const requestedVideo = requestedSlug ? documents.find(doc => doc.slug === requestedSlug) : undefined;
  const summaries = documents.filter((doc, index) => index < 100 || doc === requestedVideo || selected.has(text(doc.id))).map(doc => ({
    id: doc.id, _status: doc._status, title: doc.title, slug: doc.slug, excerpt: doc.excerpt,
    cover: doc.cover, year: doc.year, firstPublishedAt: doc.firstPublishedAt, credits: doc.credits, gallery: doc.gallery, sharedFilm: doc.sharedFilm,
    ...(kind === "video" ? { film: doc.film, videoSource: doc.videoSource, youtubeUrl: doc.youtubeUrl }
      : { film: doc.film, palette: doc.palette, turntableFrames: doc.turntableFrames }),
  }));
  return (await hydrateDocuments(summaries, "live", projectCollections[kind])).map(doc => toPublicProject(doc, kind));
});

export function getPublicProjects(kind: ProjectKind, selectedVideoIds: string[] = [], requestedVideoSlug?: string): Promise<PublicProject[]> {
  // Primitive canonical arguments allow independently constructed curation
  // arrays to share a read. Feed ordering is independent of this membership set.
  const selected = kind === "video" ? [...new Set(selectedVideoIds)].slice(0, 101).sort() : [];
  const requestedSlug = kind === "video" && requestedVideoSlug && validSlug(requestedVideoSlug) ? requestedVideoSlug : undefined;
  return readPublicProjects(kind, JSON.stringify(selected), requestedSlug);
}

export const getPublicProject = cache(async (kind: ProjectKind, slug: string): Promise<PublicProject | null> => {
  const preview = await localPreview();
  if (preview) return preview.projects.find(project => project.kind === kind && project.slug === slug) ?? null;
  if (!siteExpansionEnabled() || !validSlug(slug)) return null;
  const { readDocuments } = await import("../cms/store");
  const raw = (await readDocuments(projectCollections[kind], "live")).find(doc => doc.slug === slug && doc._status === "published");
  return raw ? toPublicProject((await hydrateDocuments([raw], "live", projectCollections[kind]))[0], kind) : null;
});

export function toPublicSiteSettings(value: unknown, scope: ContentScope = "live"): SiteSettings {
  const raw = object(value);
  const home = object(raw.homepage);
  const video = object(raw.videoPage);
  const homepage = defaultHomepage();
  homepage.palette = homePalette(home.palette);
  for (const { key } of HOME_SECTIONS) {
    const choice = object(home[key]);
    const source = choice.source === "photograph" || choice.source === "media" ? choice.source : "none";
    const image = source === "media" ? toPublicMedia(choice.image, scope) : null;
    homepage[key] = { source, photographId: source === "photograph" ? text(choice.photographId) || null : null, image: image?.mimeType.startsWith("image/") ? image : null };
  }
  const photoIds = (value: unknown) => Array.isArray(value) ? [...new Set(value.map(item => text(object(item).photographId)).filter(Boolean))] : [];
  return {
    homepage,
    videoPage: {
      heading: text(video.heading).trim() || "Video", intro: text(video.intro),
      featuredVideoId: relationshipId(video.featuredVideo) || null,
      orderedVideoIds: Array.isArray(video.orderedVideos) ? [...new Set(video.orderedVideos.slice(0, 100).map(item => relationshipId(object(item).video)).filter(Boolean))] : [],
    },
    intro: typeof raw.intro === "string" ? raw.intro : defaultSiteSettings.intro,
    contactEmail: typeof raw.contactEmail === "string" ? raw.contactEmail : defaultSiteSettings.contactEmail,
    socialLinks: Array.isArray(raw.socialLinks) ? raw.socialLinks.map(item => ({ label: text(object(item).label), url: text(object(item).url) })) : [],
    featuredPhotoId: text(raw.featuredPhotoId) || null, ambientAudio: toPublicMedia(raw.ambientAudio, scope),
    colourPhotoIds: photoIds(raw.colourPhotoIds), monochromePhotoIds: photoIds(raw.monochromePhotoIds), newsletterEnabled: raw.newsletterEnabled === true,
  };
}

const readSettings = withPublicIntro(async () => {
  const preview = await localPreview();
  if (preview) return preview.settings;
  if (!siteExpansionEnabled()) return null;
  const { readDocuments } = await import("../cms/store");
  const result = (await readDocuments("site-settings", "live")).find(doc => doc._status === "published");
  // A never-published/unpublished global is an empty result, not a draft fallback.
  return result ? toPublicSiteSettings((await hydrateDocuments([result], "live"))[0]) : null;
});

export const getPublicSiteSettings = cache(readSettings);
