import type { CSSProperties } from "react";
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

export function ProjectBand({
  label,
  index,
  count,
  onPrevious,
  onNext,
}: {
  label: string;
  index: number;
  count: number;
  onPrevious?: () => void;
  onNext?: () => void;
}) {
  return (
    <footer className="project-band">
      <span className="project-band-label">{label}</span>
      {count > 0 ? (
        <nav aria-label={`${label} navigation`}>
          <button
            type="button"
            aria-label={`Previous ${label === "Films" ? "film" : "look"}`}
            onClick={onPrevious}
            disabled={!onPrevious || count < 2}
          >
            <ProjectArrow direction="previous" />
          </button>
          <span aria-live="polite" aria-atomic="true">
            {index + 1} / {count}
          </span>
          <button
            type="button"
            aria-label={`Next ${label === "Films" ? "film" : "look"}`}
            onClick={onNext}
            disabled={!onNext || count < 2}
          >
            <ProjectArrow direction="next" />
          </button>
        </nav>
      ) : null}
    </footer>
  );
}
