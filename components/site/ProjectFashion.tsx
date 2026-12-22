"use client";

import { useState } from "react";
import Link from "next/link";
import BlogContent from "@/app/blog/content";
import type { PublicProject } from "@/lib/site/types";
import { TurntableViewer } from "@/components/garment-viewer/TurntableViewer";
import { ProjectMedia } from "./ProjectMedia";
import { SharedMedia } from "@/components/media/SharedMedia";
import { ProjectBand, projectLight } from "./ProjectControls";
import { useDevelop } from "./useDevelop";
import { paletteStyle } from "@/lib/site/palette-style";
import "./projects.css";

export function ProjectFashion({
  projects,
  preview = false,
  detail = false,
}: {
  projects: PublicProject[];
  preview?: boolean;
  detail?: boolean;
}) {
  const [selected, setSelected] = useState(0);
  const [positions, setPositions] = useState<Record<string, number>>({});
  const project = projects[selected];
  const candidates = [project.cover, project.sharedPlayback, project.film, ...project.gallery].filter(
    (item): item is NonNullable<typeof item> => Boolean(item),
  );
  const media = candidates.filter(
    (item, index) => candidates.findIndex((candidate) => candidate.id === item.id) === index,
  );
  const position = Math.min(positions[project.id] || 0, Math.max(0, media.length - 1));
  const next = media.length > 1 ? media[(position + 1) % media.length] : null;
  const look = useDevelop<HTMLElement>(`${project.id}:${position}`, ".project-look-frame:not([hidden])");
  const copy = useDevelop<HTMLElement>(project.id, ".project-fashion-copy, .project-look-strip, .project-collections", "type");
  const selectFrame = (index: number) => {
    look.current?.scrollTo(0, 0);
    setPositions((current) => ({ ...current, [project.id]: index }));
  };
  return (
    <main
      className={`project-spread project-fashion site-project-detail--fashion${preview ? " site-project-preview--fashion" : ""}`}
      style={projectLight(project)}
    >
      <h1 className="project-section-heading">Fashion</h1>
      {preview ? (
        <p className="project-preview" role="status">
          Private preview. Unpublished changes are not visible on the public site.
        </p>
      ) : null}
      <div className="project-centre">
        <section ref={copy} className="project-looks" style={paletteStyle(project.palette)}>
          <div className="project-fashion-copy">
            {project.year ? <p className="project-metadata">{project.year}</p> : null}
            <h2>{project.title}</h2>
            {project.excerpt ? <p>{project.excerpt}</p> : null}
            {project.credits ? (
              <section className="project-credits">
                <h3>Credits</h3>
                <p>{project.credits}</p>
              </section>
            ) : null}
            {project.body ? (
              <div className="project-fashion-body">
                <BlogContent body={project.body} preview={preview} />
              </div>
            ) : null}
          </div>
          {media.length > 1 ? (
            <div className="project-look-strip" aria-label={`${project.title} looks`}>
              {media.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`View look ${index + 1}`}
                  aria-pressed={position === index}
                  onClick={() => selectFrame(index)}
                >
                  <span
                    className="project-look-thumbnail"
                    style={
                      "mimeType" in item && item.mimeType.startsWith("image/")
                        ? { backgroundImage: `url(${JSON.stringify(item.url)})` }
                        : "poster" in item && item.poster ? { backgroundImage: `url(${JSON.stringify(item.poster)})` }
                        : undefined
                    }
                  />
                  <span className="project-sr">Look {index + 1}</span>
                </button>
              ))}
            </div>
          ) : null}
          <div className="project-collections">
            {projects.length > 1 ? (
              <>
                <p className="project-metadata">Other collections</p>
                {projects.map((item, index) =>
                  index !== selected ? (
                    <Link
                      className="project-collection-link"
                      key={item.id}
                      href={`/fashion/${encodeURIComponent(item.slug)}`}
                      onNavigate={(event) => {
                        event.preventDefault();
                        look.current?.scrollTo(0, 0);
                        look.current?.parentElement?.scrollTo(0, 0);
                        copy.current?.scrollTo(0, 0);
                        setSelected(index);
                      }}
                    >
                      {item.title} <span aria-hidden="true">↗</span>
                    </Link>
                  ) : null,
                )}
              </>
            ) : null}
            <Link href={detail ? "/fashion" : `/fashion/${encodeURIComponent(project.slug)}`} transitionTypes={detail ? ["folio-back"] : undefined}>
              {detail ? "All fashion projects" : "Collection details"}
            </Link>
          </div>
        </section>
        <div className="project-light-slit" aria-hidden="true" />
        <section ref={look} className="project-look" aria-label={`${project.title} — selected look`}>
          {media.map((item, index) => (
            <div className="project-look-frame" hidden={index !== position} key={item.id}>
              {"mimeType" in item
                ? (index === position || item.mimeType.startsWith("image/") ? <ProjectMedia media={item} eager={index === 0} /> : null)
                : index === position ? <figure className="site-project-media"><SharedMedia media={item} /></figure> : null}
            </div>
          ))}
          {!media.length && !project.turntableFrames.length ? (
            <p className="project-media-empty">Images and media for this project are not available yet.</p>
          ) : null}
          {project.turntableFrames.length ? (
            <section className="project-turntable">
              <h3>Views</h3>
              <TurntableViewer frames={project.turntableFrames} label={`${project.title} — garment views`} />
            </section>
          ) : null}
        </section>
        <div className="project-light-slit project-light-slit--right" aria-hidden="true" />
        {next ? (
          <button
            className="project-look-next"
            type="button"
            aria-label={`View next look, ${((position + 1) % media.length) + 1}`}
            onClick={() => selectFrame((position + 1) % media.length)}
          >
            <span
              style={
                "mimeType" in next && next.mimeType.startsWith("image/") ? { backgroundImage: `url(${JSON.stringify(next.url)})` }
                  : "poster" in next && next.poster ? { backgroundImage: `url(${JSON.stringify(next.poster)})` } : undefined
              }
            />
          </button>
        ) : (
          <div className="project-look-next project-look-next--empty" />
        )}
      </div>
      <ProjectBand
        label="Fashion"
        index={position}
        count={media.length}
        onPrevious={() => selectFrame((position - 1 + media.length) % media.length)}
        onNext={() => selectFrame((position + 1) % media.length)}
      />
    </main>
  );
}
