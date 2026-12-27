import Link from "next/link";
import type { ProjectKind } from "@/lib/site/types";
import "./projects.css";

export function ProjectUnavailable({ kind, slug }: { kind: ProjectKind; slug?: string }) {
  const href = `/${kind}${slug ? `/${encodeURIComponent(slug)}` : ""}`;
  return <main className="project-spread project-empty"><h1>{kind === "video" ? "Films" : "Fashion"}</h1><section className="site-empty" role="status">
    <h2>{slug ? "This project didn't load." : "Projects didn't load."}</h2>
    <a href={href}>Try again</a><Link href="/">View photographs</Link>
  </section></main>;
}
