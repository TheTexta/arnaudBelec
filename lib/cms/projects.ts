import { randomUUID } from "node:crypto";
import { sql } from "@payloadcms/db-postgres";
import { hasText } from "@payloadcms/richtext-lexical/shared";
import { APIError, ValidationError, type CollectionConfig, type CollectionBeforeOperationHook, type CollectionBeforeChangeHook, type PayloadRequest } from "payload";
import { isCmsUser } from "./auth";
import { contentMedia } from "./content";
import { canonicalYoutubeUrl, effectiveVideoSource, youtubeVideoId } from "../media/youtube";
import { mergePagePalette, pagePaletteField, validatePagePalette } from "./page-palette";
import { mediaId, requireSiteExpansion, siteAdmin, siteExpansionEnabled, siteRead, validateSiteMedia, type MediaUse } from "./site-access";
import { nativeTransaction, nativeEditRevision, isStatusOnlyUnpublish, isStaleNativeWrite, nextNativeRevision } from "./native-write";
import { adaptiveReviewEndpoint } from "./adaptive-review";

const WRITE = Symbol("native project write");
type Current = { edit_revision: number; first_published_at: string | null; slug: string };
type Write = { token: typeof WRITE; current?: Current; restoring: boolean; statusOnly?: boolean };
const state = (req: PayloadRequest) => req.context as { arnaudProject?: Write };

export function projectMediaUses(data: Record<string, unknown>, collection?: "videos" | "fashion-projects"): MediaUse[] {
  const uses: MediaUse[] = [];
  for (const [field, kind] of [["cover", "image"], ["film", "video"], ["gallery", "image"], ["turntableFrames", "image"]] as const) {
    if (field === "film" && collection !== "fashion-projects" && effectiveVideoSource(data.videoSource, Boolean(data.film)) !== "upload") continue;
    const values = Array.isArray(data[field]) ? data[field] as unknown[] : [data[field]];
    for (const value of values) {
      if (value == null || value === "") continue;
      const id = mediaId(value);
      if (!id) throw new APIError(`Select verified media for ${field}.`, 400);
      uses.push({ id, kind });
    }
  }
  if (data.body) uses.push(...contentMedia(data.body).map(id => ({ id })));
  return uses;
}

function projectCollection(slug: "videos" | "fashion-projects"): CollectionConfig {
  // Identifiers are fixed schema constants, never request input.
  const table = sql.raw(`arnaud_cms.${slug === "videos" ? "videos" : "fashion_projects"}`);
  const versions = sql.raw(`arnaud_cms.${slug === "videos" ? "_videos_v" : "_fashion_projects_v"}`);
  const beforeOperation: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
    requireSiteExpansion();
    if (operation === "read" && !isCmsUser(req.user) && "draft" in args) args.draft = false;
    if (!["create", "update", "restoreVersion"].includes(operation)) return args;
    if (!isCmsUser(req.user)) throw new APIError("Sign in to Arnaud’s admin.", 403);
    const restoring = operation === "restoreVersion";
    if (restoring && (!("draft" in args) || args.draft !== true)) throw new APIError("Restore this version as a private draft.", 400);
    state(req).arnaudProject = { token: WRITE, restoring };
    if (operation === "create") return args;
    const db = await nativeTransaction(req, "Site");
    const id = "id" in args ? args.id : undefined;
    const result = restoring
      ? await db.execute(sql`select p.edit_revision, p.first_published_at, p.slug from ${table} p join ${versions} v on v.parent_id = p.id where v.id = ${id}::uuid for update of p`)
      : await db.execute(sql`select edit_revision, first_published_at, slug from ${table} where id = ${id}::uuid for update`);
    const row = result.rows[0];
    if (!row) throw new APIError("This project no longer exists. Return to the project list.", 404);
    const current: Current = { edit_revision: nativeEditRevision(row.edit_revision, "content"), first_published_at: row.first_published_at as string | null, slug: String(row.slug) };
    const data = "data" in args ? args.data as Record<string, unknown> : {};
    const statusOnly = isStatusOnlyUnpublish(data);
    if (isStaleNativeWrite(data.editRevision, current.edit_revision, { restoring, statusOnly })) throw new APIError("This project changed in another tab. Reload before saving; saved versions are retained.", 409);
    state(req).arnaudProject = { token: WRITE, current, restoring, statusOnly };
    return args;
  };
  const beforeChange: CollectionBeforeChangeHook = async ({ data, originalDoc, req, operation }) => {
    requireSiteExpansion();
    const write = state(req).arnaudProject;
    if (!write || write.token !== WRITE) throw new APIError("The project write was not initialized.", 503);
    const current = write.current;
    const firstPublishedAt = current?.first_published_at ?? null;
    const nextSlug = data.slug || originalDoc?.slug || `project-${randomUUID()}`;
    if (firstPublishedAt && current?.slug !== nextSlug && !write.restoring) throw new ValidationError({ collection: slug, errors: [{ path: "slug", message: "A published project’s URL cannot be changed." }], req });
    data.slug = firstPublishedAt && write.restoring ? current!.slug : nextSlug;
    const publishing = data._status === "published" && !write.restoring;
    data.firstPublishedAt = firstPublishedAt || (publishing ? new Date().toISOString() : null);
    data.editRevision = nextNativeRevision(current?.edit_revision ?? 0, write.statusOnly);
    try {
      const merged = { ...originalDoc, ...data };
      if (slug === "fashion-projects") {
        merged.palette = mergePagePalette(originalDoc?.palette, data.palette);
        if (data.palette !== undefined) data.palette = merged.palette;
        const validation = validatePagePalette(merged.palette);
        if (publishing && validation !== true) throw new ValidationError({ collection: slug, errors: [{ path: "palette", message: validation }], req });
      } else {
        const source = effectiveVideoSource(merged.videoSource, Boolean(merged.film));
        if (publishing && (merged.videoSource != null && !["upload", "youtube", "none"].includes(merged.videoSource))) throw new APIError("Choose Upload, YouTube or None as the primary video source.", 400);
        if (publishing && source === "upload" && !mediaId(merged.film)) throw new APIError("Select a verified primary film before publishing.", 400);
        if (publishing && source === "youtube" && !youtubeVideoId(merged.youtubeUrl)) throw new APIError("Enter a valid YouTube URL or video ID before publishing.", 400);
        if (data.youtubeUrl && canonicalYoutubeUrl(data.youtubeUrl)) data.youtubeUrl = canonicalYoutubeUrl(data.youtubeUrl);
      }
      const uses = projectMediaUses(merged, slug);
      data.mediaReferences = await validateSiteMedia(req, uses, publishing);
      if (publishing && !uses.length && (!merged.body || !hasText(merged.body)) && !(slug === "videos" && effectiveVideoSource(merged.videoSource, Boolean(merged.film)) === "youtube" && youtubeVideoId(merged.youtubeUrl))) throw new APIError("Add text or verified media before publishing.", 400);
    } catch (error) {
      if (!(error instanceof APIError) || error.status !== 400) throw error;
      throw new ValidationError({ collection: slug, errors: [{ path: "body", message: (error as Error).message }], req });
    }
    if (operation !== "create" && !write.statusOnly) {
      const db = await nativeTransaction(req, "Site");
      await db.execute(sql`update ${table} set edit_revision = ${data.editRevision} where id = ${originalDoc.id}::uuid`);
    }
    return data;
  };
  return {
    slug, labels: slug === "videos" ? { singular: "Video", plural: "Videos" } : { singular: "Fashion project", plural: "Fashion projects" },
    // Avoid extending Payload's shared lock relationship (and querying its new
    // columns) while the expansion migration has not yet been enabled.
    lockDocuments: siteExpansionEnabled() ? { duration: 300 } : false, disableBulkEdit: true,
    endpoints: slug === "videos" ? [{ path: "/:id/adaptive-review", method: "get", handler: adaptiveReviewEndpoint }] : [],
    admin: { hidden: () => !siteExpansionEnabled(), useAsTitle: "title", defaultColumns: ["title", "cover", "_status", "updatedAt"], description: "Save a private draft, check the cover and preview, then Publish. Video page display order lives in Site settings; list sorting here does not change the website.", preview: doc => `/cms/project-preview?collection=${slug}&id=${encodeURIComponent(String(doc.id))}`,
      components: { edit: { UnpublishButton: "/components/cms/NativeUnpublish#NativeUnpublish" } } },
    access: { create: siteAdmin, update: siteAdmin, delete: () => false, readVersions: siteAdmin, read: siteRead },
    versions: { drafts: { autosave: { interval: 1500 } }, maxPerDoc: 0 },
    hooks: { beforeOperation: [beforeOperation], beforeChange: [beforeChange] },
    fields: [
      { name: "title", type: "text", required: true, defaultValue: "Untitled", maxLength: 200 },
      { name: "slug", type: "text", required: true, unique: true, index: true, maxLength: 100,
        validate: (value: string | null | undefined) => !value || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) || "Use lowercase letters, numbers and hyphens.",
        admin: { description: "Generated for drafts when blank. Fixed after first publication." } },
      { name: "excerpt", type: "textarea", maxLength: 500 },
      { name: "cover", label: "Project cover", type: "upload", relationTo: "media", filterOptions: { mimeType: { contains: "image/" } }, admin: { description: "Choose a verified image with alternative text. This is the project’s list image, not its primary film. Uploading a cover alone does not publish it." } },
      ...(slug === "fashion-projects" ? [pagePaletteField()] : [
        { name: "videoSource", type: "select" as const, options: [{ label: "Uploaded film", value: "upload" }, { label: "YouTube", value: "youtube" }, { label: "None", value: "none" }], admin: { description: "Blank preserves legacy behavior: use the uploaded film when present, otherwise none. Switching source never deletes the original film." } },
        { name: "youtubeUrl", label: "YouTube URL or video ID", type: "text" as const, maxLength: 2048, admin: { description: "Uses YouTube’s player; this is not an upload or master import.", condition: (_data: unknown, siblings: Record<string, unknown>) => siblings?.videoSource === "youtube" } },
        { name: "sourceGuidance", type: "ui" as const, admin: { components: { Field: "/components/cms/ProjectWorkflow#VideoWorkflow" } } },
      ]),
      { name: "film", type: "upload", relationTo: "media", filterOptions: { mimeType: { contains: "video/" } }, admin: slug === "videos" ? { condition: (_data, siblings) => effectiveVideoSource(siblings?.videoSource, Boolean(siblings?.film)) === "upload" || siblings?.videoSource == null } : undefined },
      { name: "body", type: "richText" },
      { name: "gallery", type: "upload", relationTo: "media", hasMany: true, filterOptions: { mimeType: { contains: "image/" } }, admin: { description: "Arrange selected images in their reading order. Keep the project cover separate." } },
      { name: "turntableFrames", type: "upload", relationTo: "media", hasMany: true, filterOptions: { mimeType: { contains: "image/" } }, admin: { description: "Frames play in this order. Reorder selections before previewing the garment." } },
      { name: "credits", type: "textarea", maxLength: 5000 },
      { name: "year", type: "text", maxLength: 20 },
      ...(slug === "videos" ? [{ name: "adaptiveReview", type: "ui" as const, admin: { components: { Field: "/components/cms/AdaptiveReview#AdaptiveReviewField" } } }] : []),
      { name: "editRevision", type: "number", defaultValue: 0, required: true, access: { read: siteAdmin }, admin: { readOnly: true, position: "sidebar" } },
      { name: "firstPublishedAt", type: "date", admin: { readOnly: true, position: "sidebar" } },
      { name: "mediaReferences", type: "relationship", relationTo: "media", hasMany: true, hidden: true, access: { read: siteAdmin } },
    ],
  };
}

export const Videos = projectCollection("videos");
export const FashionProjects = projectCollection("fashion-projects");
