"use client";

import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import BlogContent from "@/app/blog/content";
import type { PublicProject, VideoPageSettings } from "@/lib/site/types";
import { ProjectPlayback } from "./ProjectPlayback";
import { ProjectMedia } from "./ProjectMedia";
import { ProjectBand, projectLight } from "./ProjectControls";
import { useDevelop } from "./useDevelop";
import "./projects.css";

function Screening({ project }: { project: PublicProject }) {
  const [started, setStarted] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  const uploaded = project.videoSource === "upload" && project.film || project.videoSource === "shared" && project.sharedPlayback;
  const canWatch =
    project.videoSource === "youtube"
      ? Boolean(project.youtubeId)
      : Boolean(uploaded && !project.sharedPlayback?.private);
  function watch() {
    setStarted(true);
    // Preserve the native player's recovery and adaptive source selection.
    const video = screen.current?.querySelector("video");
    if (video) void video.play().catch(() => video.focus());
  }
  return (
    <>
      <div className="project-screening" ref={screen} onPlay={() => setStarted(true)}>
        {started || uploaded ? (
          <ProjectPlayback project={project} eager />
        ) : project.cover ? (
          <ProjectMedia media={project.cover} eager />
        ) : (
          <div className="project-poster-empty">No poster available.</div>
        )}
        {!started && canWatch ? (
          <button type="button" className="project-watch-overlay" onClick={watch} aria-label={`Watch ${project.title}`}>
            <span>Watch film</span>
          </button>
        ) : null}
      </div>
      {!started && project.videoSource === "youtube" && project.youtubeId ? (
        <a className="project-source" href={`https://www.youtube.com/watch?v=${project.youtubeId}`}>
          Watch on YouTube ↗
        </a>
      ) : null}
    </>
  );
}

export function ProjectFilms({
  projects,
  videoPage,
  preview = false,
  detail = false,
}: {
  projects: PublicProject[];
  videoPage?: VideoPageSettings;
  preview?: boolean;
  detail?: boolean;
}) {
  const [selected, setSelected] = useState(0);
  const [archive, setArchive] = useState(false);
  const project = projects[selected];
  const stills = project.gallery.filter(
    (media) => media.mimeType.startsWith("image/") && media.id !== project.cover?.id,
  );
  const [frame, setFrame] = useState(0);
  const archiveTarget = useRef<HTMLButtonElement>(null);
  const archiveFocus = useRef<FocusOptions | null>(null);
  const theatre = useDevelop<HTMLElement>(archive ? `still-${frame}` : project.id, ".project-film-work, :scope > figure");
  const programme = useDevelop<HTMLElement>(Number(archive), ":scope > div, :scope > button", "type");
  useLayoutEffect(() => {
    if (!archiveFocus.current) return;
    archiveTarget.current?.focus(archiveFocus.current);
    archiveFocus.current = null;
  }, [archive]);

  function toggleArchive(event: MouseEvent<HTMLButtonElement>) {
    // Reveal the focused control for keyboard users without jumping the scroll position on tap.
    archiveFocus.current = { preventScroll: event.detail > 0 };
    setArchive(!archive);
  }

  const select = (index: number) => {
    theatre.current?.scrollTo(0, 0);
    theatre.current?.parentElement?.scrollTo(0, 0);
    setSelected(index);
    setArchive(false);
    setFrame(0);
  };
  return (
    <main
      className={`project-spread project-films site-project-detail--video${preview ? " site-project-preview--video" : ""}`}
      style={projectLight(project)}
    >
      <div className="project-section-heading">
        <h1>{videoPage?.heading && videoPage.heading !== "Video" ? videoPage.heading : "Films"}</h1>
      </div>
      {preview ? (
        <p className="project-preview" role="status">
          Private preview. Unpublished changes are not visible on the public site.
        </p>
      ) : null}
      <div className={`project-centre${archive ? " project-centre--archive" : ""}`}>
        <section ref={theatre} className="project-theatre" aria-label={archive ? "Archive still" : "Screening area"}>
          {archive ? (
            <ProjectMedia key={stills[frame].id} media={stills[frame]} eager />
          ) : (
            <div className="project-film-work">
              <Screening key={project.id} project={project} />
              <header className="project-film-title">
                {project.year ? <p className="project-metadata">{project.year}</p> : null}
                <h2>{project.title}</h2>
              </header>
              {project.excerpt ? <p className="project-film-excerpt">{project.excerpt}</p> : null}
              {detail && project.body ? (
                <div className="project-film-body">
                  <BlogContent body={project.body} preview={preview} />
                </div>
              ) : null}
              {project.credits ? (
                <section className="project-credits">
                  <h3>Credits</h3>
                  <p>{project.credits}</p>
                </section>
              ) : null}
              {detail
                ? project.gallery
                    .filter((media) => !media.mimeType.startsWith("image/") && media.id !== project.film?.id)
                    .map((media) => <ProjectMedia key={media.id} media={media} />)
                : null}
            </div>
          )}
        </section>
        <aside ref={programme} className="project-programme" aria-label={archive ? "Film archive" : "Film programme"}>
          {archive ? (
            <>
              <div>
                <h2>{project.title}</h2>
                <p>Archive stills</p>
                <p>
                  {frame + 1} / {stills.length}
                </p>
                <div className="project-archive-thumbs">
                  {stills.map((media, index) => (
                    <button
                      key={media.id}
                      ref={index === frame ? archiveTarget : undefined}
                      type="button"
                      aria-label={`View archive still ${index + 1}`}
                      aria-pressed={index === frame}
                      onClick={() => setFrame(index)}
                    >
                      <ProjectMedia media={media} />
                    </button>
                  ))}
                </div>
              </div>
              <button type="button" className="project-text-link" onClick={toggleArchive}>
                Back to film
              </button>
            </>
          ) : (
            <>
              <div>
                {videoPage?.intro ? <p className="project-programme-intro">{videoPage.intro}</p> : null}
                <div className="project-programme-list">
                  {projects.map((item, index) => (
                    <Link
                      className="project-programme-item"
                      prefetch={false}
                      href={`/video/${encodeURIComponent(item.slug)}`}
                      key={item.id}
                      onNavigate={(event) => {
                        event.preventDefault();
                        select(index);
                      }}
                      aria-current={selected === index ? "true" : undefined}
                    >
                      {item.cover?.mimeType.startsWith("image/") ? (
                        <ProjectMedia media={item.cover} />
                      ) : (
                        <span className="project-no-thumbnail" aria-hidden="true" />
                      )}
                      <span>
                        <span>
                          {item.title}
                          {selected === index ? " " : ""}
                        </span>
                        {item.year ? <small>{item.year}</small> : null}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
              <div className="project-programme-links">
                {stills.length ? (
                  <button ref={archiveTarget} type="button" className="project-text-link" onClick={toggleArchive}>
                    Archive stills <span aria-hidden="true">↗</span>
                  </button>
                ) : null}
                <Link href={detail ? "/video" : `/video/${encodeURIComponent(project.slug)}`} transitionTypes={detail ? ["folio-back"] : undefined}>
                  {detail ? "All films" : "Film details"}
                </Link>
              </div>
            </>
          )}
        </aside>
      </div>
      <ProjectBand
        label="Films"
        index={archive ? frame : selected}
        count={archive ? stills.length : projects.length}
        onPrevious={() =>
          archive
            ? setFrame((value) => (value - 1 + stills.length) % stills.length)
            : select((selected - 1 + projects.length) % projects.length)
        }
        onNext={() =>
          archive ? setFrame((value) => (value + 1) % stills.length) : select((selected + 1) % projects.length)
        }
      />
    </main>
  );
}
