import { notFound } from "next/navigation";
import { defaultSiteSettings, type ProjectKind, type PublicProject } from "@/lib/site/types";
import { getPublicProjects, getPublicSiteSettings } from "@/lib/site/public";
import { arrangeVideos } from "@/lib/site/video-page";
import { ProjectDetail } from "./ProjectDetail";
import { ProjectUnavailable } from "./ProjectState";
import { readPublicProject } from "./project-data";
import { PublicSiteFrame } from "./PublicSiteFrame";

export async function ProjectRoute({ kind, slug }: { kind: ProjectKind; slug: string }) {
  const { project, unavailable } = await readPublicProject(kind, slug);
  if (unavailable) return <PublicSiteFrame><ProjectUnavailable kind={kind} slug={slug} /></PublicSiteFrame>;
  if (!project) notFound();
  if (kind === "video") {
    // The list is secondary. A missing programme must not obscure a valid permalink.
    const { videoPage } = await getPublicSiteSettings().catch(() => defaultSiteSettings);
    const selected = [videoPage.featuredVideoId, ...videoPage.orderedVideoIds].filter((id): id is string => Boolean(id));
    const videos = await getPublicProjects(kind, selected).catch((): PublicProject[] => []);
    const programme = arrangeVideos([...videos, project], videoPage);
    return <PublicSiteFrame><ProjectDetail project={project} programme={programme} videoPage={videoPage} /></PublicSiteFrame>;
  }
  const collections = await getPublicProjects(kind).catch((): PublicProject[] => []);
  return <PublicSiteFrame palette={project.palette}><ProjectDetail project={project} programme={collections} /></PublicSiteFrame>;
}
