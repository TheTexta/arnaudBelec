import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { PublicProject } from "@/lib/site/types";

export function projectLight(project?: PublicProject): CSSProperties {
  const image = project?.cover?.mimeType.startsWith("image/")
    ? project.cover
    : project?.gallery.find((media) => media.mimeType.startsWith("image/"));
  return image ? ({ "--project-light": `url(${JSON.stringify(image.url)})` } as CSSProperties) : {};
}

export function ProjectArrow({ direction }: { direction: "previous" | "next" }) {
  return (
    <svg viewBox="0 0 32 20" aria-hidden="true">
      <path d={direction === "next" ? "M3 10h25m-6-6 6 6-6 6" : "M29 10H4m6-6-6 6 6 6"} />
    </svg>
  );
}

type Action = (() => void) | string;

export function ProjectBand({
  label, index, count, onPrevious, onNext, children, summary,
}: {
  label: "Films" | "Fashion";
  index: number;
  count: number;
  onPrevious?: Action;
  onNext?: Action;
  children?: ReactNode;
  summary?: ReactNode;
}) {
  const control = (direction: "previous" | "next", action?: Action) => {
    const title = `${direction === "next" ? "Next" : "Previous"} ${label === "Films" ? "film" : "look"}`;
    const arrow = <ProjectArrow direction={direction} />;
    if (typeof action === "string" && count > 1) return <Link aria-label={title} href={action}
      transitionTypes={[`folio-${direction}`]} prefetch={false}>{arrow}</Link>;
    return <button type="button" aria-label={title} onClick={typeof action === "function" ? action : undefined}
      disabled={!action || count < 2}>{arrow}</button>;
  };
  return (
    <footer className="project-band" data-tile="lower-light">
      {children}
      {summary ?? (count > 0 ? (
        <nav aria-label={`${label} navigation`}>
          {control("previous", onPrevious)}
          <span aria-live="polite" aria-atomic="true">{index + 1} / {count}</span>
          {control("next", onNext)}
        </nav>
      ) : null)}
    </footer>
  );
}
