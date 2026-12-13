import { notFound } from "next/navigation";
import { cmsEnabled } from "@/lib/cms/session";
import { siteExpansionEnabled } from "@/lib/cms/site-access";
import { toPublicPost } from "@/lib/blog/public";
import { hydrateDocuments } from "@/lib/site/content";
import { getPublicProjects, toPublicProject, toPublicSiteSettings } from "@/lib/site/public";
import { pagePalette } from "@/lib/site/page-palette";
import type { PublicMedia } from "@/lib/site/types";
import BlogContent from "@/components/site/BlogContent";
import { ProjectDetail } from "@/components/site/ProjectDetail";
import { ProjectIndex } from "@/components/site/ProjectIndex";
import { PalettePreview } from "@/components/site/PalettePreview";
import { nonPhotoFonts } from "@/app/non-photo-fonts";
import "@/app/blog/blog.css";

export type CmsPreviewProps = {
  view: "preview" | "project-preview" | "video-page-preview";
  query: Record<string, string | string[] | undefined>;
};

const privateMedia = (media: PublicMedia | null) => media ? { ...media, url: `/blog/media/${encodeURIComponent(media.id)}` } : null;

// The /cms route must authenticate before invoking this private server component.
// Private media uses the authenticated /blog/media/:id gateway, never a signed URL.
export default async function CmsPreview({ view, query }: CmsPreviewProps) {
  if (!cmsEnabled()) notFound();
  if (view !== "preview" && !siteExpansionEnabled()) notFound();
  const { readDocuments } = await import("@/lib/cms/store");
  if (view === "video-page-preview") {
    const raw = (await readDocuments("site-settings", "edit"))[0];
    if (!raw) notFound();
    const settings = toPublicSiteSettings(raw, "edit");
    // Match the existing preview: draft curation/copy, only live video projects.
    const live = await getPublicProjects("video", [settings.videoPage.featuredVideoId, ...settings.videoPage.orderedVideoIds].filter((id): id is string => Boolean(id)));
    const projects = live.map(project => ({ ...project, cover: privateMedia(project.cover), film: privateMedia(project.film), adaptivePlayback: undefined }));
    return <div className={`${nonPhotoFonts} site-project-preview site-project-preview--video`}>
      <p className="site-preview-notice" role="status">Private preview. Unpublished changes are not visible on the public site.</p>
      <ProjectIndex kind="video" projects={projects} videoPage={settings.videoPage} />
    </div>;
  }
  const id = query.id;
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  if (view === "preview") {
    const raw = (await readDocuments("posts", "edit", id)).find(doc => doc.id === id);
    if (!raw) notFound();
    const post = toPublicPost((await hydrateDocuments([raw], "edit"))[0], "edit");
    return <div className={nonPhotoFonts}><PalettePreview preset="journal" palette={pagePalette(post.palette)}>
      <section className="journal-shell cms-preview">
        <p className="site-preview-notice" role="status">Private preview. Unpublished changes are not visible on the public site.</p>
        <article className="journal-article"><h1>{post.title}</h1><p>{post.excerpt}</p><BlogContent body={post.body} preview /></article>
      </section>
    </PalettePreview></div>;
  }
  const collection = query.collection;
  if (collection !== "videos" && collection !== "fashion-projects") notFound();
  const raw = (await readDocuments(collection, "edit", id)).find(doc => doc.id === id);
  if (!raw) notFound();
  const project = toPublicProject((await hydrateDocuments([raw], "edit"))[0], collection === "videos" ? "video" : "fashion", "edit");
  return <div className={nonPhotoFonts}><PalettePreview preset="fashion" palette={project.palette}><ProjectDetail project={project} preview /></PalettePreview></div>;
}
