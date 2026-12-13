import type { PoolClient } from "pg";
import { CmsError } from "./database";
import type { Doc } from "./model";
import { defaultSiteSettings } from "../site/types";
import { homepageFields, homepageMediaUses } from "./homepage";
import { validateVideoPage } from "./video-page";
import { uuid, validateSiteMedia } from "./site-access";
import { textField } from "./posts";
import { referenceField } from "./projects";

export { uuid } from "./site-access";
export const validPhotoId = (value: unknown) => !value || uuid(value) || "Use a photograph UUID.";
export function validContactEmail(value: unknown) {
  return !value || (typeof value === "string" && /^[^\s<>@:]+@[^\s<>@:]+\.[^\s<>@:]+$/.test(value)) || "Enter an email address without a mailto: prefix.";
}
export function validSocialUrl(value: unknown) {
  if (typeof value !== "string" || !value || /[\s\u0000-\u001f\u007f]/.test(value)) return "Use an https:// or mailto: link.";
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname && !url.username && !url.password) return true;
    if (url.protocol === "mailto:" && url.pathname && !url.search && !url.hash && validContactEmail(decodeURIComponent(url.pathname)) === true) return true;
  } catch { /* Invalid URL: return the same field error below. */ }
  return "Use an https:// or mailto: link.";
}

function photoField(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (!uuid(value)) throw new CmsError("Use photograph UUIDs in curated lists and the featured image.", 400);
  return value.toLowerCase();
}
function photoList(value: unknown): { photographId: string }[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 10000) throw new CmsError("Choose at most 10000 photographs in each curated list.", 400);
  return value.map(item => {
    const photographId = photoField(item && typeof item === "object" && !Array.isArray(item) ? item.photographId : null);
    if (!photographId) throw new CmsError("Use photograph UUIDs in curated lists.", 400);
    return { photographId };
  });
}

export async function validateSettings(db: PoolClient, data: Doc, publishing: boolean): Promise<Doc> {
  const doc: Doc = {
    intro: textField(data.intro, "Intro", 5000, defaultSiteSettings.intro),
    contactEmail: textField(data.contactEmail, "Contact email", 320, defaultSiteSettings.contactEmail),
    homepage: homepageFields(data.homepage, publishing),
    videoPage: await validateVideoPage(data.videoPage, db, publishing),
    ambientAudio: referenceField(data.ambientAudio, "ambientAudio"),
    featuredPhotoId: photoField(data.featuredPhotoId),
    colourPhotoIds: photoList(data.colourPhotoIds),
    monochromePhotoIds: photoList(data.monochromePhotoIds),
    newsletterEnabled: data.newsletterEnabled ?? false,
  };
  if (typeof doc.newsletterEnabled !== "boolean") throw new CmsError("Choose whether the newsletter is enabled.", 400);
  if (publishing && validContactEmail(doc.contactEmail) !== true) throw new CmsError("Enter a valid contact email.", 400);
  const links = data.socialLinks ?? [];
  if (!Array.isArray(links) || links.length > 50) throw new CmsError("Add at most 50 social links.", 400);
  doc.socialLinks = links.map(link => {
    if (!link || typeof link !== "object" || Array.isArray(link)) throw new CmsError("Add a label and safe URL for every social link.", 400);
    const label = textField(link.label, "Social link label", 100);
    const url = textField(link.url, "Social link URL", 2048);
    if (publishing && (!label.trim() || validSocialUrl(url) !== true)) throw new CmsError("Add a label and safe URL for every social link.", 400);
    return { label, url };
  });
  const uses = await homepageMediaUses(doc.homepage, publishing);
  if (typeof doc.ambientAudio === "string") uses.unshift({ id: doc.ambientAudio, kind: "audio" });
  doc.mediaReferences = await validateSiteMedia(db, uses, publishing);
  return doc;
}
