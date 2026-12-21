import type { PublicMedia } from "./types";
import type { RichTextBody, RichTextNode } from "./content-types";
import { sharedAssetId, sharedNodeSelection, sharedPlayback, type SharedPlayback, type SharedSelection } from "../dextery-media/placements";
import type { Kind } from "../cms/model";

export type ContentScope = "live" | "edit";
export type Raw = Record<string, unknown>;
export const text = (value: unknown) => typeof value === "string" ? value : "";
export const object = (value: unknown): Raw => value && typeof value === "object" && !Array.isArray(value) ? value as Raw : {};
export const relationshipId = (value: unknown) => typeof value === "string" ? value : text(object(value).id);
export const validSlug = (value: string) => value.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

export function toPublicMedia(value: unknown, scope: ContentScope = "live"): PublicMedia | null {
  const media = object(value);
  const id = text(media.id), filename = text(media.filename), mimeType = text(media.mimeType);
  if (media.verified !== true || !id || !filename || !mimeType) return null;
  // Never serialize storage keys, signed URLs, hashes or arbitrary file URLs.
  return {
    id, url: scope === "edit" ? `/blog/media/${encodeURIComponent(id)}` : `/api/cms/media/file/${encodeURIComponent(filename)}`,
    filename, mimeType, alt: text(media.alt), caption: text(media.caption),
    width: typeof media.width === "number" && Number.isFinite(media.width) ? media.width : null,
    height: typeof media.height === "number" && Number.isFinite(media.height) ? media.height : null,
  };
}

export function safeLink(value: unknown): string {
  const url = text(value).trim();
  if (/[\u0000-\u0020\u007f\\]/.test(url)) return "#";
  return /^(?:https?:|mailto:|tel:)/i.test(url) || /^\/(?!\/)/.test(url) || url.startsWith("#") ? url : "#";
}

type Resolvers = {
  media: (value: unknown) => PublicMedia | null;
  post: (value: unknown) => { id: string; slug: string } | null;
  shared?: (value: SharedSelection) => SharedPlayback | null;
};
const directions = new Set(["ltr", "rtl"]);
const alignments = new Set(["left", "start", "center", "right", "end", "justify", ""]);

// Rebuild the JSON instead of spreading nodes: populated relationships, editor
// state and unknown node fields must never reach an anonymous client component.
export function publicBody(value: unknown, scope: ContentScope = "live", resolvers?: Resolvers): RichTextBody {
  let count = 0;
  function visit(value: unknown, depth = 0): RichTextNode | null {
    const raw = object(value);
    if (!text(raw.type) || ++count > 10_000 || depth > 100) return null;
    const node: RichTextNode = { type: text(raw.type), version: typeof raw.version === "number" ? raw.version : 1 };
    if (Array.isArray(raw.children)) node.children = raw.children.flatMap(child => { const result = visit(child, depth + 1); return result ? [result] : []; });
    if (typeof raw.direction === "string" && directions.has(raw.direction)) node.direction = raw.direction;
    else if ("direction" in raw) node.direction = null;
    if (typeof raw.format === "number" || typeof raw.format === "string" && alignments.has(raw.format)) node.format = raw.format;
    if (typeof raw.indent === "number") node.indent = Math.max(0, Math.min(20, raw.indent));
    if (raw.type === "text" || raw.type === "tab") {
      node.text = text(raw.text);
      if (typeof raw.detail === "number") node.detail = raw.detail;
      if (raw.mode === "normal" || raw.mode === "token" || raw.mode === "segmented") node.mode = raw.mode;
    }
    if (raw.type === "heading" && /^h[1-6]$/.test(text(raw.tag))) node.tag = raw.tag;
    if (raw.type === "list") {
      node.listType = raw.listType === "number" || raw.listType === "check" ? raw.listType : "bullet";
      node.tag = raw.listType === "number" ? "ol" : "ul";
      if (typeof raw.start === "number") node.start = raw.start;
    }
    if (raw.type === "listitem") {
      if (typeof raw.value === "number") node.value = raw.value;
      if (typeof raw.checked === "boolean") node.checked = raw.checked;
    }
    if (raw.type === "upload" && raw.relationTo === "shared-media") {
      const selection = sharedNodeSelection(raw);
      return { type: "shared-upload", version: 1, value: selection ? resolvers?.shared?.(selection) ?? null : null };
    }
    if (raw.type === "shared-upload") return { type: "shared-upload", version: 1, value: sharedPlayback(raw.value, scope === "edit") };
    if (raw.type === "upload") {
      node.relationTo = "media";
      node.value = raw.relationTo === "media" ? (resolvers ? resolvers.media(raw.value) : toPublicMedia(raw.value, scope)) : null;
    }
    if (raw.type === "link" || raw.type === "autolink") {
      const fields = object(raw.fields);
      const doc = object(fields.doc);
      const populated = object(doc.value);
      const slug = text(populated.slug), id = text(populated.id);
      const related = fields.linkType === "internal" && doc.relationTo === "posts"
        ? (resolvers ? resolvers.post(doc.value) : id && validSlug(slug) && (scope === "edit" || populated._status === "published") ? { id, slug } : null) : null;
      node.fields = {
        linkType: fields.linkType === "internal" ? "internal" : "custom",
        newTab: fields.newTab === true,
        ...(fields.linkType === "internal"
          ? { doc: related ? { relationTo: "posts", value: related } : null }
          : { url: safeLink(fields.url) }),
      };
    }
    return node;
  }
  const root = visit(object(value).root);
  return { root: {
    type: "root", children: root?.children ?? [], direction: root?.direction === "ltr" || root?.direction === "rtl" ? root.direction : null,
    format: typeof root?.format === "string" && alignments.has(root.format) ? root.format as RichTextBody["root"]["format"] : "",
    indent: typeof root?.indent === "number" ? root.indent : 0, version: 1,
  } };
}

const mediaFields = ["cover", "film", "ambientAudio"] as const;
const mediaArrays = ["gallery", "turntableFrames"] as const;
const homeSections = ["photography", "journal", "video", "fashion"] as const;

// Only used on the server after the live/edit document read. No persistent cache:
// every request must ask the media gateway for current publication permission.
export async function hydrateDocuments(documents: Raw[], scope: ContentScope, collection?: Exclude<Kind, "site-settings">): Promise<Raw[]> {
  const mediaIds = new Set<string>(), postIds = new Set<string>();
  let hasShared = false;
  const remember = (value: unknown) => { const id = relationshipId(value); if (id) mediaIds.add(id); };
  let count = 0;
  function scan(value: unknown, depth = 0) {
    if (++count > 100_000 || depth > 100) return;
    const node = object(value);
    if (node.type === "upload" && node.relationTo === "media") remember(node.value);
    if (sharedNodeSelection(node)) hasShared = true;
    if (node.type === "link" || node.type === "autolink") {
      const fields = object(node.fields), doc = object(fields.doc);
      if (fields.linkType === "internal" && doc.relationTo === "posts") {
        const id = relationshipId(doc.value); if (id) postIds.add(id);
      }
    }
    if (Array.isArray(node.children)) node.children.forEach(child => scan(child, depth + 1));
  }
  for (const doc of documents) {
    if (sharedAssetId(doc.sharedFilm)) hasShared = true;
    mediaFields.forEach(key => remember(doc[key]));
    mediaArrays.forEach(key => { if (Array.isArray(doc[key])) doc[key].forEach(remember); });
    const home = object(doc.homepage);
    homeSections.forEach(key => { const choice = object(home[key]); if (choice.source === "media") remember(choice.image); });
    scan(object(doc.body).root);
  }
  const enabled = hasShared && process.env.DEXTERY_MEDIA_ENABLED === "true";
  const [mediaRows, relatedPosts, shared] = await Promise.all([
    mediaIds.size ? import("../cms/media").then(({ getMedia }) => getMedia([...mediaIds], scope)) : [],
    postIds.size ? import("../cms/store").then(({ readDocuments }) => readDocuments("posts", scope)) : [],
    enabled && scope === "live" && collection
      ? import("../cms/shared-media").then(({ sharedPublications }) => sharedPublications(collection, documents)).catch(() => null)
      : null,
  ]);
  const media = new Map<string, PublicMedia & { verified: true }>();
  for (const row of mediaRows) {
    const safe = toPublicMedia(row, scope);
    if (safe && mediaIds.has(safe.id)) media.set(safe.id, { ...safe, verified: true });
  }
  const posts = new Map<string, { id: string; slug: string; _status: unknown }>();
  for (const row of relatedPosts) {
    const id = text(row.id), slug = text(row.slug);
    if (postIds.has(id) && validSlug(slug) && (scope === "edit" || row._status === "published")) posts.set(id, { id, slug, _status: row._status });
  }
  const resolveMedia = (value: unknown) => media.get(relationshipId(value)) ?? null;
  return documents.map(doc => {
    function resolveShared(selection: SharedSelection): SharedPlayback | null {
      if (!enabled) return null;
      if (scope === "edit") return { ...selection, label: `Shared ${selection.kind}`, private: true };
      const item = shared?.get(`${doc.id}/${selection.id}`);
      return item?.kind === selection.kind ? item : null;
    }
    const hydrated: Raw = { ...doc, body: publicBody(doc.body, scope, { media: resolveMedia, post: value => posts.get(relationshipId(value)) ?? null, shared: resolveShared }) };
    mediaFields.forEach(key => { hydrated[key] = resolveMedia(doc[key]); });
    const sharedFilm = sharedAssetId(doc.sharedFilm);
    if (sharedFilm) hydrated.sharedPlayback = resolveShared({ id: sharedFilm, kind: "video" });
    mediaArrays.forEach(key => { hydrated[key] = Array.isArray(doc[key]) ? doc[key].flatMap(value => { const item = resolveMedia(value); return item ? [item] : []; }) : []; });
    if (doc.homepage) {
      const home = object(doc.homepage);
      hydrated.homepage = { ...home };
      for (const key of homeSections) {
        const choice = object(home[key]);
        object(hydrated.homepage)[key] = { ...choice, image: choice.source === "media" ? resolveMedia(choice.image) : null };
      }
    }
    return hydrated;
  });
}

export function sortPublished(documents: Raw[]): Raw[] {
  return documents.filter(doc => doc._status === "published").sort((a, b) =>
    text(b.firstPublishedAt).localeCompare(text(a.firstPublishedAt)) || text(b.id).localeCompare(text(a.id)));
}
