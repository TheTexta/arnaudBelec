import type { RichTextBody, RichTextNode } from "../site/content-types";
import type { PublicMedia } from "../site/types";

// Kept browser-safe: the server content module also owns database hydration.
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === "string" ? value : "";

/** Only already-sanitized media, never a stored URL or unverified relationship. */
export function journalImage(value: unknown, preview = false): PublicMedia | null {
  const node = object(value), media = object(node.value);
  const url = text(media.url);
  if (node.type !== "upload" || node.relationTo !== "media" || !text(media.mimeType).startsWith("image/")) return null;
  if (!/^\/api\/cms\/media\/file\/[^/]+$/.test(url) && !(preview && /^\/blog\/media\/[^/]+$/.test(url))) return null;
  return media as PublicMedia;
}

/** A narrow body projection lets the existing gateway batch-authorize list covers. */
export function coverProjection(body: unknown): RichTextBody {
  const uploads: RichTextNode[] = [];
  let count = 0;
  function visit(value: unknown, depth = 0) {
    if (++count > 10_000 || depth > 100) return;
    const node = object(value);
    if (node.type === "upload" && node.relationTo === "media") {
      uploads.push({ type: "upload", version: 1, relationTo: "media", value: node.value });
      return;
    }
    if (Array.isArray(node.children)) node.children.forEach(child => visit(child, depth + 1));
  }
  visit(object(body).root);
  return { root: { type: "root", children: uploads, direction: null, format: "", indent: 0, version: 1 } };
}

export function journalCover(body: RichTextBody): PublicMedia | null {
  for (const node of body.root.children) {
    const image = journalImage(node);
    if (image) return image;
  }
  return null;
}

/** Keep nested images in the text: removing their containers could lose content. */
export function journalSpreads(body: RichTextBody, preview = false) {
  const images: PublicMedia[] = [];
  const children = body.root.children.filter(node => {
    const image = journalImage(node, preview);
    if (!image) return true;
    images.push(image);
    return false;
  });
  return { images, body: { ...body, root: { ...body.root, children } } };
}

export function utcDay(value: string | null | undefined): string {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}

export function journalDate(value: string | null | undefined): string {
  const day = utcDay(value);
  return day ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(day)) : "Publication date unavailable";
}
