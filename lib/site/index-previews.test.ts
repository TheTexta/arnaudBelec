import assert from "node:assert/strict";
import test from "node:test";
import type { JournalSummary } from "../blog/public";
import type { PublicPhotograph } from "../supabase-public";
import { contactPortrait } from "./homepage";
import { indexPreviews } from "./index-previews";
import { defaultSiteSettings, type PublicMedia, type PublicProject } from "./types";

function photo(id: string): PublicPhotograph {
  return { id, src: `/${id}.jpg`, filename: `${id}.jpg`, width: 1200, height: 800,
    title: id, altText: id, backgroundHex: null, palette: [], hasPaletteAnalysis: false };
}

function media(name: string, mimeType = "image/jpeg"): PublicMedia {
  return { id: name, url: `/api/cms/media/file/${name}`, filename: name,
    mimeType, alt: name, caption: "", width: 1200, height: 800 };
}

function project(id: string, kind: PublicProject["kind"], images: Partial<PublicProject>): PublicProject {
  return { id, kind, title: id, slug: id, excerpt: "", body: { root: { type: "root", version: 1, children: [], format: "", direction: null, indent: 0 } },
    cover: null, film: null, videoSource: "none", youtubeId: null, palette: null,
    gallery: [], turntableFrames: [], credits: "", year: "", firstPublishedAt: null, ...images };
}

function post(cover: PublicMedia | null): JournalSummary {
  return { id: "journal", title: "Journal", slug: "journal", updatedAt: "", cover };
}

test("all five Index destinations use the published imagery for their section", () => {
  const filmCover = media("programme.jpg");
  const fashionStill = media("look.jpg");
  const journalCover = media("story.jpg");
  const settings = {
    ...defaultSiteSettings,
    featuredPhotoId: "opening",
    videoPage: { ...defaultSiteSettings.videoPage, featuredVideoId: "selected" },
  };
  const previews = indexPreviews(settings, [photo("other"), photo("opening")],
    [project("latest", "video", { cover: media("latest.jpg") }), project("selected", "video", { cover: filmCover })],
    [project("fashion", "fashion", { gallery: [media("clip.mp4", "video/mp4"), fashionStill] })],
    [post(null), post(journalCover)]);
  assert.deepEqual(previews, {
    "/photos": ["/opening.jpg", contactPortrait],
    "/video": [filmCover.url, "/opening.jpg", contactPortrait],
    "/fashion": [fashionStill.url, "/opening.jpg", contactPortrait],
    "/blog": [journalCover.url, "/opening.jpg", contactPortrait],
    "/contact": [contactPortrait],
  });
});

test("author overrides take precedence only when present in the public inputs and are images", () => {
  const override = media("override.jpg");
  const still = media("still.jpg");
  const settings = { ...defaultSiteSettings, homepage: {
    ...defaultSiteSettings.homepage,
    photography: { source: "photograph" as const, photographId: "missing", image: null },
    video: { source: "media" as const, photographId: null, image: override },
    journal: { source: "media" as const, photographId: null, image: media("audio.mp3", "audio/mpeg") },
    fashion: { source: "photograph" as const, photographId: "chosen", image: null },
  } };
  const previews = indexPreviews(settings, [photo("opening"), photo("chosen")], [project("film", "video", { gallery: [still] })], [], []);
  assert.deepEqual(previews["/video"], [override.url, still.url, "/opening.jpg", contactPortrait]);
  assert.deepEqual(previews["/photos"], ["/opening.jpg", contactPortrait]);
  assert.deepEqual(previews["/blog"], ["/opening.jpg", contactPortrait]);
  assert.deepEqual(previews["/fashion"], ["/chosen.jpg", "/opening.jpg", contactPortrait]);
});

test("an empty catalogue still has a real bundled portrait for every Index destination", () => {
  const previews = indexPreviews(defaultSiteSettings, [], [], [], []);
  assert.equal(Object.keys(previews).length, 5);
  for (const images of Object.values(previews)) assert.deepEqual(images, [contactPortrait]);
});
