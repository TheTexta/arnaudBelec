import type { ProjectKind, PublicProject, VideoPageSettings } from "@/lib/site/types";
import { getPublicProjects } from "@/lib/site/public";
import { ProjectIndex } from "./ProjectIndex";
import { ProjectUnavailable } from "./ProjectState";

export async function ProjectFeed({ kind, videoPage, initialSlug }: { kind: ProjectKind; videoPage?: VideoPageSettings; initialSlug?: string }) {
  let projects: PublicProject[];
  try {
    const selected = videoPage ? [videoPage.featuredVideoId, ...videoPage.orderedVideoIds].filter((id): id is string => Boolean(id)) : [];
    projects = await getPublicProjects(kind, selected, initialSlug);
  } catch {
    return <ProjectUnavailable kind={kind} />;
  }
  return <ProjectIndex kind={kind} projects={projects} videoPage={videoPage} initialSlug={initialSlug} />;
}
