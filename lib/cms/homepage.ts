import { CmsError } from "./database";
import type { Doc } from "./model";
import { HOME_SECTIONS, DEFAULT_HOME_PALETTE, validHexColour } from "../site/homepage";
import { readPhotographCatalogue } from "../supabase-public";
import { mediaId, uuid, type MediaUse } from "./site-access";

export const validHomeColour = (value: unknown) => validHexColour(value) || "Use a six-digit hex colour, such as #ff278f.";
const object = (value: unknown): Doc => value && typeof value === "object" && !Array.isArray(value) ? value as Doc : {};
const fail = (path: string, message: string): never => { throw new HomepageValidationError(path, message); };
export class HomepageValidationError extends CmsError {
  constructor(public path: string, message: string) { super(message, 400); }
}

export function mergeHomepage(original: unknown, incoming: unknown) {
  const before = object(original), after = object(incoming);
  return Object.fromEntries(["palette", ...HOME_SECTIONS.map(item => item.key)].map(key => [key, { ...object(before[key]), ...object(after[key]) }]));
}

export function homepageFields(value: unknown, publishing: boolean): Doc {
  if (value != null && (typeof value !== "object" || Array.isArray(value))) fail("homepage", "Configure the homepage before publishing.");
  const home = object(value), palette = object(home.palette);
  if (home.palette != null && (typeof home.palette !== "object" || Array.isArray(home.palette))) fail("homepage.palette", "Choose homepage colours.");
  const result: Doc = { palette: {} };
  for (const [key, fallback] of Object.entries(DEFAULT_HOME_PALETTE)) {
    const colour = palette[key] ?? fallback;
    if (typeof colour !== "string" || colour.length > 7 || (publishing && !validHexColour(colour))) fail(`homepage.palette.${key}`, "Use a six-digit hex colour, such as #ff278f.");
    (result.palette as Doc)[key] = validHexColour(colour) ? colour.toLowerCase() : colour;
  }
  for (const { key } of HOME_SECTIONS) {
    const path = `homepage.${key}`;
    if (home[key] != null && (typeof home[key] !== "object" || Array.isArray(home[key]))) fail(path, "Choose a supported image source.");
    const choice = object(home[key]);
    const source = choice.source ?? "none";
    if (typeof source !== "string" || !["none", "media", "photograph"].includes(source)) fail(`${path}.source`, "Choose a supported image source.");
    const image = mediaId(choice.image);
    if (choice.image != null && choice.image !== "" && !image) fail(`${path}.image`, "Choose an image from the Media library.");
    const photographId = choice.photographId == null || choice.photographId === "" ? null : choice.photographId;
    if (photographId !== null && !uuid(photographId)) fail(`${path}.photographId`, "Choose a published photograph.");
    if (publishing && source === "media" && !image) fail(`${path}.image`, "Choose an image from the Media library, or set Image source to Section default.");
    if (publishing && source === "photograph" && !photographId) fail(`${path}.photographId`, "Choose a published photograph, or set Image source to Section default.");
    // Inactive selections remain saved, but never appear in mediaReferences.
    result[key] = { source, image, photographId: typeof photographId === "string" ? photographId.toLowerCase() : null };
  }
  return result;
}

async function requirePhotographs() {
  const photos = await readPhotographCatalogue();
  if (photos === null) throw new CmsError("Couldn’t load published photographs. Try again.", 503);
  return photos;
}

export async function homepageMediaUses(value: unknown, publishing: boolean): Promise<MediaUse[]> {
  const home = homepageFields(value, publishing);
  const uses: MediaUse[] = [];
  const selectedPhotos: { path: string; id: string }[] = [];
  for (const { key } of HOME_SECTIONS) {
    const choice = object(home[key]);
    if (choice.source === "media" && typeof choice.image === "string") uses.push({ id: choice.image, kind: "image" });
    if (publishing && choice.source === "photograph" && typeof choice.photographId === "string") selectedPhotos.push({ path: `homepage.${key}`, id: choice.photographId });
  }
  if (selectedPhotos.length) {
    const photographs = new Map((await requirePhotographs()).map(photo => [photo.id, photo]));
    for (const { path, id } of selectedPhotos) {
      const photo = photographs.get(id);
      if (!photo) fail(`${path}.photographId`, "That photograph is unavailable. Choose a current published photograph and publish again.");
      if (!photo?.altText?.trim()) fail(`${path}.photographId`, "Add alt text to this photograph before using it on the homepage.");
    }
  }
  return uses;
}

// Authentication belongs to the route; this returns no private catalogue fields.
export async function homepagePhotographs(): Promise<{ id: string; title: string; url: string }[]> {
  return (await requirePhotographs()).map(({ id, title, filename, src }) => ({ id, title: title || filename, url: src }));
}
