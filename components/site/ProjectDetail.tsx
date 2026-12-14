import type { PublicProject } from "@/lib/site/types";
import { ProjectFashion } from "./ProjectFashion";
import { ProjectFilms } from "./ProjectFilms";

export function ProjectDetail({ project, preview = false }: { project: PublicProject; preview?: boolean }) {
  return project.kind === "fashion" ? <ProjectFashion projects={[project]} preview={preview} detail /> : <ProjectFilms projects={[project]} preview={preview} detail />;
}
