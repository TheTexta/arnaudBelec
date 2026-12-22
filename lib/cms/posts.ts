import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { CmsError } from "./database";
import type { Doc } from "./model";
import { validateContent } from "./content";
import { validatePagePalette } from "./page-palette";
import { validateSiteMedia } from "./site-access";

export function textField(value: unknown, field: string, limit: number, fallback = ""): string {
  if (value == null) return fallback;
  if (typeof value !== "string" || value.length > limit) throw new CmsError(`${field} must contain at most ${limit} characters.`, 400);
  return value;
}

export function paletteFields(value: unknown, publishing: boolean): Doc | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new CmsError("Choose the section palette or a custom palette.", 400);
  const input = value as Doc;
  const palette: Doc = { mode: input.mode ?? "inherit" };
  if (typeof palette.mode !== "string" || !["inherit", "custom"].includes(palette.mode)) throw new CmsError("Choose the section palette or a custom palette.", 400);
  for (const key of ["background", "colourA", "colourB", "accent"]) {
    if (input[key] != null) palette[key] = textField(input[key], `Palette ${key}`, 7);
  }
  const validation = validatePagePalette(palette);
  if (publishing && validation !== true) throw new CmsError(validation, 400);
  return palette;
}

export function documentFields(data: Doc, publishing: boolean, prefix: "post" | "project"): Doc {
  const title = textField(data.title, "Title", 200, data.title === undefined ? "Untitled" : "");
  if (publishing && !title.trim()) throw new CmsError("Add a title before publishing.", 400);
  const slug = textField(data.slug, "Slug", 100).trim() || `${prefix}-${randomUUID()}`;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new CmsError("Use lowercase letters, numbers and hyphens in the slug.", 400);
  return { title, slug, excerpt: textField(data.excerpt, "Excerpt", 500), body: data.body ?? null };
}

export async function validatePost(db: PoolClient, data: Doc, publishing: boolean): Promise<Doc> {
  const doc = documentFields(data, publishing, "post");
  doc.palette = paletteFields(data.palette, publishing);
  const content = doc.body == null ? { mediaReferences: [], sharedSelections: [], hasText: false } : validateContent(doc.body);
  if (publishing && !content.mediaReferences.length && !content.sharedSelections.length && !content.hasText) throw new CmsError("Write something or insert verified media before publishing.", 400);
  doc.mediaReferences = await validateSiteMedia(db, content.mediaReferences.map(id => ({ id })), publishing);
  return doc;
}
