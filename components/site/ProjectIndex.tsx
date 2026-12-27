import Link from "next/link";
import type { ProjectKind, PublicProject, VideoPageSettings } from "@/lib/site/types";
import { arrangeVideos } from "@/lib/site/video-page";
import { ProjectFilms } from "./ProjectFilms";
import { ProjectFashion } from "./ProjectFashion";
import "./projects.css";

export function ProjectIndex({ kind, projects, videoPage, initialSlug }: { kind: ProjectKind; projects: PublicProject[]; videoPage?: VideoPageSettings; initialSlug?: string }) {
  const title = kind === "video" ? videoPage?.heading && videoPage.heading !== "Video" ? videoPage.heading : "Films" : "Fashion";
  const ordered = kind === "video" && videoPage ? arrangeVideos(projects, videoPage) : projects;
  if (ordered.length) return kind === "video" ? <ProjectFilms projects={ordered} videoPage={videoPage} initialSlug={initialSlug} /> : <ProjectFashion projects={ordered} />;
  return <main className={`project-spread project-empty site-project-index--${kind}`}>
    <h1>{title}</h1>
    {kind === "video" && videoPage?.intro ? <p className="site-video-intro">{videoPage.intro}</p> : null}
    <section className="site-empty">
      <h2>{kind === "video" ? "No films published yet." : "No fashion projects published yet."}</h2>
      <p>{kind === "video" ? "Films will appear here as they are released." : "Collections and projects will appear here when available."}</p>
      <Link href="/">Explore the photographs</Link>
      <Link href="/blog">Read the Journal</Link>
    </section>
  </main>;
}
