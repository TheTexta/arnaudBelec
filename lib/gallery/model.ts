import { eligiblePhotographs, type PhotoGroups, type PhotoMode } from "../photographs/presentation";
import type { SiteSettings } from "../site/types";
import type { PublicPhotograph as Photo } from "../supabase-public";

export type Selection = { id: string; mode: PhotoMode };
export type Edits = Record<PhotoMode, Photo[]>;
export function edits(photos: Photo[], groups?: PhotoGroups): Edits {
  function ordered(mode: Exclude<PhotoMode, "all">, ids: string[] = []) {
    const eligible = new Map(eligiblePhotographs(photos, mode, groups).map((p) => [p.id, p]));
    return [...new Set(ids)].flatMap((id) => eligible.get(id) ?? []);
  }
  return {
    all: photos,
    colour: ordered("colour", groups?.colourPhotoIds),
    monochrome: ordered("monochrome", groups?.monochromePhotoIds),
  };
}
// Browsing crosses edit boundaries; colour matching stays within the current edit.
export function gallerySequence(sets: Edits) {
  const curated = [...sets.colour, ...sets.monochrome];
  const assigned = new Set(curated.map((photo) => photo.id));
  return [...curated, ...sets.all.filter((photo) => !assigned.has(photo.id))];
}
export function select(sets: Edits, id: string, mode?: string): Selection {
  for (const key of ["colour", "monochrome"] as const) {
    if (mode !== "all" && sets[key].some((p) => p.id === id)) return { id, mode: key };
  }
  return { id, mode: "all" };
}
export function first(sets: Edits, settings: SiteSettings) {
  const choice = settings.homepage.photography;
  const opening =
    [settings.featuredPhotoId, choice.source === "photograph" ? choice.photographId : null]
      .map((id) => sets.all.find((p) => p.id === id))
      .find(Boolean) ??
    sets.colour[0] ??
    sets.all[0];
  return opening ? select(sets, opening.id) : null;
}
export const title = (p: Photo) => p.title?.trim() || p.filename;
// Use the existing allowlisted Next resize endpoint for cross-origin originals.
export function imageURL(p: Pick<Photo, "src">, width = 1920) {
  return p.src.startsWith("https://") ? `/_next/image?url=${encodeURIComponent(p.src)}&w=${width}&q=75` : p.src;
}
export function galleryLink({ id, mode }: Selection, variant = "B") {
  return `/?${new URLSearchParams({ photo: id, mode, ...(variant === "A" ? { variant } : {}) })}`;
}
export function printMetadata(photo: Photo) {
  return {
    title: `${title(photo)} — Arnaud Belec`,
    description: photo.altText?.trim() || "Photograph by Arnaud Belec",
    canonical: galleryLink({ id: photo.id, mode: "all" }),
  };
}
export function swipe(dx: number, dy: number, width: number, elapsed: number) {
  return (
    Math.abs(dx) > 10 &&
    Math.abs(dx) > 1.22 * Math.abs(dy) &&
    (Math.abs(dx) > Math.min(104, width * 0.13) || (Math.abs(dx) > 26 && Math.abs(dx) / Math.max(1, elapsed) > 0.46))
  );
}
