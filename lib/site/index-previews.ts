import { publishedJournalPosts, type JournalSummary } from "../blog/public";
import { edits, first, imageURL } from "../gallery/model";
import { loadPublicPhotographs, type PublicPhotograph } from "../supabase-public";
import { HOME_SECTIONS, contactPortrait, homePreview } from "./homepage";
import { getPublicProjects } from "./public";
import type { PublicMedia, PublicProject, SiteSettings } from "./types";
import { arrangeVideos } from "./video-page";

export type IndexDestination = typeof HOME_SECTIONS[number]["href"] | "/contact";
export type IndexPreviews = Record<IndexDestination, string[]>;

function firstImage(media: (PublicMedia | null)[]) {
  return media.find(item => item?.mimeType.startsWith("image/"))?.url;
}

function projectImage(projects: PublicProject[]) {
  for (const { cover, gallery, turntableFrames } of projects) {
    const image = firstImage([cover, ...gallery, ...turntableFrames]);
    if (image) return image;
  }
}

export function indexPreviews(
  settings: SiteSettings,
  photographs: PublicPhotograph[],
  films: PublicProject[],
  fashion: PublicProject[],
  journal: JournalSummary[],
): IndexPreviews {
  const opening = first(edits(photographs, settings), settings);
  const photograph = photographs.find(photo => photo.id === opening?.id);
  const photo = photograph && imageURL(photograph, 1080);
  const related = {
    photography: photo,
    video: projectImage(arrangeVideos(films, settings.videoPage)),
    fashion: projectImage(fashion),
    journal: firstImage(journal.map(post => post.cover)),
  };
  const previews: IndexPreviews = {
    "/contact": [contactPortrait],
    "/photos": [],
    "/video": [],
    "/fashion": [],
    "/blog": [],
  };
  for (const { key, href } of HOME_SECTIONS) {
    const choice = homePreview(settings.homepage[key], photographs);
    const override = choice && (choice.native ? choice.src : imageURL(choice, 1080));
    previews[href] = [...new Set([override, related[key], photo, contactPortrait].filter((src): src is string => Boolean(src)))];
  }
  return previews;
}

export async function loadIndexPreviews(settings: SiteSettings): Promise<IndexPreviews> {
  const { featuredVideoId, orderedVideoIds } = settings.videoPage;
  const [photographs, films, fashion, journal] = await Promise.all([
    loadPublicPhotographs(),
    getPublicProjects("video", [...(featuredVideoId ? [featuredVideoId] : []), ...orderedVideoIds]).catch(() => []),
    getPublicProjects("fashion").catch(() => []),
    publishedJournalPosts(1).then(({ posts }) => posts, () => []),
  ]);
  return indexPreviews(settings, photographs, films, fashion, journal);
}
