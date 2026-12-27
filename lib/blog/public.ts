import { localPreview } from "../site/local-preview";
import { cache } from "react";
import { cmsEnabled } from "../cms/session";
import type { RichTextBody } from "../site/content-types";
import { hydrateDocuments, object, publicBody, sortPublished, text, validSlug, type ContentScope } from "../site/content";
import { pagePalette, type PagePalette } from "../site/page-palette";
import type { PublicMedia } from "../site/types";
import { coverProjection, journalCover } from "./presentation";

export type PublishedPost = {
  id: string;
  title: string;
  slug: string;
  excerpt?: string | null;
  body: RichTextBody;
  palette?: ({ mode: "custom" } & PagePalette) | { mode: "inherit" };
  editRevision: number;
  firstPublishedAt?: string | null;
  mediaReferences?: string[] | null;
  updatedAt: string;
  createdAt: string;
  _status?: "draft" | "published" | null;
};
export type PostSummary = Pick<PublishedPost, "id" | "title" | "slug" | "excerpt" | "firstPublishedAt" | "updatedAt">;
export type JournalSummary = PostSummary & { cover: PublicMedia | null };

function summary(value: unknown): PostSummary {
  const raw = object(value);
  return {
    id: text(raw.id), title: text(raw.title), slug: text(raw.slug), excerpt: text(raw.excerpt),
    firstPublishedAt: text(raw.firstPublishedAt) || null, updatedAt: text(raw.updatedAt),
  };
}

export function toPublicPost(value: unknown, scope: ContentScope = "live"): PublishedPost {
  const raw = object(value), palette = pagePalette(raw.palette);
  return {
    ...summary(raw), body: publicBody(raw.body, scope), palette: palette ? { mode: "custom", ...palette } : { mode: "inherit" },
    editRevision: typeof raw.editRevision === "number" ? raw.editRevision : 0, createdAt: text(raw.createdAt),
    _status: raw._status === "published" ? "published" : "draft",
  };
}

// Request-only memoization: no stale publication or populated media survives
// into another request, including after a database failure.
export const publishedPosts = cache(async (page: number): Promise<{ posts: PostSummary[]; more: boolean }> => {
  const preview = await localPreview();
  if (preview) return { posts: page > 1 ? [] : preview.posts.map(summary), more: false };
  if (!cmsEnabled()) return { posts: [], more: false };
  const { readDocuments } = await import("../cms/store");
  const posts = sortPublished(await readDocuments("posts", "live"));
  const currentPage = Number.isFinite(page) ? Math.max(1, Math.min(10_000, Math.trunc(page))) : 1;
  const start = (currentPage - 1) * 20;
  return { posts: posts.slice(start, start + 20).map(summary), more: posts.length > start + 20 };
});

/** Separate projection preserves the established lightweight summary reader. */
export const publishedJournalPosts = cache(async (page: number): Promise<{ posts: JournalSummary[]; more: boolean }> => {
  const preview = await localPreview();
  if (preview) return { posts: page > 1 ? [] : preview.posts.map(post => ({ ...summary(post), cover: journalCover(post.body) })), more: false };
  if (!cmsEnabled()) return { posts: [], more: false };
  const { readDocuments } = await import("../cms/store");
  const posts = sortPublished(await readDocuments("posts", "live"));
  const currentPage = Number.isFinite(page) ? Math.max(1, Math.min(10_000, Math.trunc(page))) : 1;
  const start = (currentPage - 1) * 20;
  const selected = posts.slice(start, start + 20);
  const covers = await hydrateDocuments(selected.map(post => ({ id: post.id, body: coverProjection(post.body) })), "live");
  return { posts: selected.map((post, index) => ({ ...summary(post), cover: journalCover(publicBody(covers[index]?.body)) })), more: posts.length > start + 20 };
});

export const nextPublishedPost = cache(async (id: string): Promise<PostSummary | null> => {
  const preview = await localPreview();
  if (preview) {
    const index = preview.posts.findIndex(post => post.id === id);
    return index >= 0 && preview.posts[index + 1] ? summary(preview.posts[index + 1]) : null;
  }
  if (!cmsEnabled()) return null;
  const { readDocuments } = await import("../cms/store");
  const posts = sortPublished(await readDocuments("posts", "live"));
  const index = posts.findIndex(post => post.id === id);
  return index >= 0 && index + 1 < posts.length ? summary(posts[index + 1]) : null;
});

export const publishedPost = cache(async (slug: string): Promise<PublishedPost | null> => {
  const preview = await localPreview();
  if (preview) return preview.posts.find(post => post.slug === slug) ?? null;
  if (!cmsEnabled() || !validSlug(slug)) return null;
  const { readDocuments } = await import("../cms/store");
  const raw = (await readDocuments("posts", "live")).find(doc => doc.slug === slug && doc._status === "published");
  return raw ? toPublicPost((await hydrateDocuments([raw], "live", "posts"))[0]) : null;
});
