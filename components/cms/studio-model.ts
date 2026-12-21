import type { Doc, Kind } from "@/lib/cms/model";
import { defaultSiteSettings } from "@/lib/site/types";

export const labels: Record<Kind, string> = {
  posts: "Journal",
  videos: "Videos",
  "fashion-projects": "Fashion projects",
  "site-settings": "Site settings",
};

export type StudioRoute =
  | { view: "overview" | "account" | "photographs" }
  | { view: "media"; id?: string }
  | { view: "list"; kind: Exclude<Kind, "site-settings"> }
  | { view: "editor"; kind: Kind; id?: string; history: boolean; versionId?: string }
  | { view: "missing" };

export function studioRoute(segments: string[], expansion: boolean): StudioRoute {
  if (!segments.length) return { view: "overview" };
  if (segments.length === 1 && ["account", "preferences"].includes(segments[0])) return { view: "account" };
  if (segments.length === 1 && segments[0] === "photographs") return { view: "photographs" };
  if (segments[0] === "globals" && segments[1] === "site-settings" && expansion) {
    if (segments.length === 2) return { view: "editor", kind: "site-settings", id: "site-settings", history: false };
    if (segments[2] === "versions" && segments.length <= 4) return { view: "editor", kind: "site-settings", id: "site-settings", history: true, versionId: segments[3] };
  }
  if (segments[0] !== "collections") return { view: "missing" };
  const kind = segments[1];
  if (kind === "media" && segments.length <= 3) return { view: "media", id: segments[2] === "create" ? undefined : segments[2] };
  if (kind !== "posts" && !(expansion && (kind === "videos" || kind === "fashion-projects"))) return { view: "missing" };
  if (segments.length === 2) return { view: "list", kind };
  if (segments.length === 3) return { view: "editor", kind, id: segments[2] === "create" ? undefined : segments[2], history: false };
  if (segments[3] === "versions" && segments[2] !== "create" && segments.length <= 5) return { view: "editor", kind, id: segments[2], history: true, versionId: segments[4] };
  return { view: "missing" };
}

export function editorPath(kind: Kind, id?: string) {
  return kind === "site-settings" ? "/cms/globals/site-settings" : `/cms/collections/${kind}/${id ? encodeURIComponent(id) : "create"}`;
}

export function previewPath(kind: Kind, id: string) {
  if (kind === "site-settings") return "/cms/video-page-preview";
  if (kind === "posts") return `/cms/preview?id=${encodeURIComponent(id)}`;
  return `/cms/project-preview?collection=${kind}&id=${encodeURIComponent(id)}`;
}

const fields: Record<Kind, string[]> = {
  posts: ["title", "slug", "excerpt", "body", "palette"],
  videos: ["title", "slug", "excerpt", "cover", "videoSource", "youtubeUrl", "film", "sharedFilm", "body", "gallery", "turntableFrames", "credits", "year"],
  "fashion-projects": ["title", "slug", "excerpt", "cover", "palette", "film", "sharedFilm", "body", "gallery", "turntableFrames", "credits", "year"],
  "site-settings": ["homepage", "videoPage", "intro", "contactEmail", "socialLinks", "featuredPhotoId", "ambientAudio", "colourPhotoIds", "monochromePhotoIds", "newsletterEnabled"],
};

export function editable(kind: Kind, doc: Doc): Doc {
  return Object.fromEntries(fields[kind].filter(key => doc[key] !== undefined).map(key => [key, doc[key]]));
}

export function fingerprint(kind: Kind, doc: Doc) {
  return JSON.stringify(editable(kind, doc));
}

export function newDocument(kind: Kind): Doc {
  return kind === "site-settings"
    ? { ...defaultSiteSettings, videoPage: { heading: "Video", intro: "", orderedVideos: [] },
        id: "site-settings", editRevision: 0, isLive: false, _status: "draft" }
    : { title: "Untitled", slug: "", excerpt: "", body: null, editRevision: 0, isLive: false, _status: "draft" };
}

// Only accept server normalisation for fields the author has not changed while
// the request was in flight. Revision/publication metadata always comes from it.
export function reconcileSave(kind: Kind, submitted: Doc, current: Doc, received: Doc): Doc {
  const result = { ...received };
  for (const key of fields[kind]) {
    if (JSON.stringify(current[key]) !== JSON.stringify(submitted[key])) result[key] = current[key];
  }
  return result;
}

export function object(value: unknown): Doc {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Doc : {};
}

export function text(value: unknown) { return typeof value === "string" ? value : ""; }
export function rows(value: unknown): Doc[] { return Array.isArray(value) ? value.map(object) : []; }
export function ids(value: unknown): string[] { return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []; }

export function publicationLabel(doc: Doc) {
  return doc.isLive ? doc._status === "draft" ? "Live · private draft" : "Published" : "Private draft";
}

export function documentTitle(kind: Kind, doc: Doc) {
  return kind === "site-settings" ? "Site settings" : text(doc.title) || "Untitled";
}

export function displayDate(value: unknown) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return "Date unavailable";
  return `${new Date(value).toLocaleString("en-GB", { timeZone: "UTC" })} UTC`;
}
