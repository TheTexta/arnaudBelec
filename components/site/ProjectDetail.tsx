import type { PublicProject, VideoPageSettings } from "@/lib/site/types";
import { ProjectFashion } from "./ProjectFashion";
import { ProjectFilms } from "./ProjectFilms";

export function ProjectDetail({
  project, preview = false, programme, videoPage,
}: {
  project: PublicProject;
  preview?: boolean;
  programme?: PublicProject[];
  videoPage?: VideoPageSettings;
}) {
  if (project.kind === "fashion") {
    const others = preview ? [] : programme?.filter(item => item.kind === "fashion" && item.id !== project.id) ?? [];
    return <ProjectFashion key={project.id} projects={[project, ...others]} preview={preview} detail />;
  }
  return <ProjectFilms projects={preview ? [project] : programme ?? [project]} initialSlug={project.slug} videoPage={videoPage} preview={preview} detail />;
}
