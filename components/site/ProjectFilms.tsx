"use client";

import { addTransitionType, startTransition, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import BlogContent from "@/app/blog/content";
import { richLinkHref } from "@/components/cms/rich-document";
import { youtubeVideoId } from "@/lib/media/youtube";
import type { PublicProject, VideoPageSettings } from "@/lib/site/types";
import { ProjectPlayback } from "./ProjectPlayback";
import { ProjectMedia } from "./ProjectMedia";
import { ProjectBand } from "./ProjectControls";
import { filmColours, filmStill, sampleFilm } from "./film-stills";
import { changeProject } from "./project-transition";
import "./projects.css";
import "./project-tiles.css";

const videoPath = (project: PublicProject) => `/video/${encodeURIComponent(project.slug)}`;

function filmBody({ body, title, videoSource, youtubeId }: PublicProject) {
  // The YouTube importer prepends a linked title. The player and heading
  // already supply both pieces, so omit only that exact generated paragraph.
  const first = body.root.children[0];
  const link = first?.children?.[0];
  if (videoSource !== "youtube" || !youtubeId || first?.type !== "paragraph" || first.children?.length !== 1 ||
    link?.type !== "link" || link.children?.length !== 1 || link.children[0].text !== title ||
    youtubeVideoId(richLinkHref(link)) !== youtubeId) return body;
  return { ...body, root: { ...body.root, children: body.root.children.slice(1) } };
}

function Screening({ project, children }: { project: PublicProject; children: ReactNode }) {
  const [started, setStarted] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  const upload = project.videoSource === "upload" && project.film;
  const shared = project.videoSource === "shared" && project.sharedPlayback;
  const youtube = project.videoSource === "youtube" && project.youtubeId;
  const poster = project.cover?.mimeType.startsWith("image/") ? project.cover : null;

  function watch() {
    setStarted(true);
    // Preserve the native player's recovery and adaptive source selection.
    const video = screen.current?.querySelector("video");
    if (video) void video.play().catch(() => video.focus());
  }
  return (
    <>
      <div
        className="project-screening"
        data-tile="film-screen"
        data-started={started}
        ref={screen}
        onPlay={() => setStarted(true)}
      >
        {started || upload || shared ? (
          <ProjectPlayback project={project} eager />
        ) : poster ? (
          <ProjectMedia media={poster} eager />
        ) : null}
        {!started && (upload || (shared && !shared.private) || youtube) ? (
          <button type="button" className="project-watch-overlay" onClick={watch} aria-label={`Watch ${project.title}`}>
            <span>Watch film</span>
          </button>
        ) : null}
      </div>
      <div className="project-film-copy" data-tile="film-notes">
        {!started && youtube ? (
          <a className="project-source" href={`https://www.youtube.com/watch?v=${youtube}`} target="_blank" rel="noreferrer">
            Watch on YouTube ↗
          </a>
        ) : null}
        {children}
      </div>
    </>
  );
}

function ProgrammeStill({ item }: { item: PublicProject }) {
  const url = filmStill(item);
  return (
    <span className="project-film-still" style={filmColours(item)} aria-hidden="true">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" decoding="async" onError={({ currentTarget }) => { currentTarget.hidden = true; }} />
      ) : null}
    </span>
  );
}

export function ProjectFilms({
  projects,
  videoPage,
  preview = false,
  detail = false,
  initialSlug,
}: {
  projects: PublicProject[];
  videoPage?: VideoPageSettings;
  preview?: boolean;
  detail?: boolean;
  initialSlug?: string;
}) {
  const film = useSearchParams()?.get("film");
  const [selection, setSelection] = useState(initialSlug);
  const filmIndex = (slug: string | null | undefined) => Math.max(0, projects.findIndex((item) => item.slug === slug));
  const selected = filmIndex(detail ? initialSlug : selection);
  const [archive, setArchive] = useState(false);
  const project = projects[selected];
  const stills = project.gallery.filter(
    (media) => media.mimeType.startsWith("image/") && media.id !== project.cover?.id,
  );
  const [frame, setFrame] = useState(0);
  const archiveTarget = useRef<HTMLButtonElement>(null);
  const archiveFocus = useRef<FocusOptions | null>(null);
  const theatre = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = theatre.current;
    const scope = node?.closest<HTMLElement>(".portfolio, .portfolio-preview") ?? node?.closest<HTMLElement>(".project-films");
    if (!scope) return;
    // Use the film's CMS palette across the page. Sample only if it's missing.
    const colours = Object.entries(filmColours(project));
    for (const [name, value] of colours) if (value) scope.style.setProperty(name, value);
    const still = filmStill(project);
    const source = still ? document.createElement("img") : node?.querySelector("video");
    const sample = () => { if (source) sampleFilm(source, scope); };
    if (!project.palette && source) {
      if (still && source.tagName === "IMG") {
        source.addEventListener("load", sample);
        source.src = still;
      } else if ("readyState" in source) {
        if (source.readyState >= 2) sample();
        else source.addEventListener("loadeddata", sample);
      }
    }
    return () => {
      source?.removeEventListener("load", sample);
      source?.removeEventListener("loadeddata", sample);
      for (const [name] of colours) scope.style.removeProperty(name);
    };
  }, [project]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
          document.fullscreenElement || document.querySelector("dialog[open]") ||
          (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable],.film-player,video,audio"))) return;
      const controls = theatre.current?.closest(".project-films")?.querySelectorAll<HTMLElement>(".project-band nav :is(button,a)");
      const action = controls?.[event.key === "ArrowLeft" ? 0 : 1];
      if (!action || action.matches(":disabled")) return;
      event.preventDefault();
      action.click();
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  useLayoutEffect(() => {
    if (detail || preview) return;
    function restore() {
      const { location } = window;
      if (location.pathname !== "/video") return;
      setArchive(false);
      setFrame(0);
      setSelection(new URLSearchParams(location.search).get("film") ?? undefined);
    }
    // Index navigation can clear the query without a popstate or a remount.
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [detail, preview, film]);
  useLayoutEffect(() => {
    if (!archiveFocus.current) return;
    archiveTarget.current?.focus(archiveFocus.current);
    archiveFocus.current = null;
  }, [archive]);

  function toggleArchive(event: MouseEvent<HTMLButtonElement>) {
    // Reveal the focused control for keyboard users without jumping the scroll position on tap.
    archiveFocus.current = { preventScroll: event.detail > 0 };
    changeProject(() => setArchive(!archive));
  }

  function selectFilm({ index, direction }: { index: number; direction?: never } | { index?: never; direction: 1 | -1 }) {
    // History updates immediately, even if the screening has not rendered yet.
    const url = new URL(window.location.href);
    const current = filmIndex(url.searchParams.get("film"));
    const target = direction === undefined ? index : (current + projects.length + direction) % projects.length;
    if (current === target) return;
    const slug = projects[target].slug;
    if (target) url.searchParams.set("film", slug);
    else url.searchParams.delete("film");
    // Next wraps history changes in a React navigation. Keep the new screening
    // in that same transition so a second browser capture cannot cancel it.
    startTransition(() => {
      if (direction) addTransitionType(direction === 1 ? "folio-next" : "folio-previous");
      window.history.pushState(null, "", url);
      theatre.current?.scrollTo(0, 0);
      theatre.current?.parentElement?.scrollTo(0, 0);
      setSelection(slug);
      setFrame(0);
    });
  }
  const count = archive ? stills.length : projects.length;
  const current = archive ? frame : selected;
  const previous = (current + count - 1) % count;
  const next = (current + 1) % count;
  function step(direction: 1 | -1) {
    if (archive) changeProject(() => setFrame(value => (value + count + direction) % count), direction);
    else selectFilm({ direction });
  }
  const indexLink = preview ? "/video" : `/video?film=${encodeURIComponent(project.slug)}`;

  return (
    <main
      className={`project-spread project-films site-project-detail--video${preview ? " site-project-preview--video" : ""}`}
      data-detail={detail}
    >
      <div className="project-section-heading" data-tile="upper-light">
        <h1>{videoPage?.heading && videoPage.heading !== "Video" ? videoPage.heading : "Films"}</h1>
      </div>
      {preview ? (
        <p className="project-preview" role="status">
          Private preview. Unpublished changes are not visible on the public site.
        </p>
      ) : null}
      <div className={`project-centre${archive ? " project-centre--archive" : ""}`}>
        <section ref={theatre} className="project-theatre" data-shared={archive ? undefined : project.id}
          aria-label={archive ? "Archive still" : "Screening area"}>
          {archive ? (
            <div className="project-archive-still" data-tile="film-screen">
              <ProjectMedia key={stills[frame].id} media={stills[frame]} eager />
            </div>
          ) : (
            <Screening key={project.id} project={project}>
              <header className="project-film-title">
                {project.year ? <p className="project-metadata">{project.year}</p> : null}
                <h2>{project.title}</h2>
              </header>
              {project.excerpt ? <p className="project-film-excerpt">{project.excerpt}</p> : null}
              {detail && project.body ? <BlogContent body={filmBody(project)} preview={preview} /> : null}
              {project.credits && (detail || !project.excerpt) ? (
                <p className="project-credits">{project.credits}</p>
              ) : null}
              {detail
                ? project.gallery
                    .filter((media) => !media.mimeType.startsWith("image/") && media.id !== project.film?.id)
                    .map((media) => <ProjectMedia key={media.id} media={media} />)
                : null}
            </Screening>
          )}
        </section>
        <aside className="project-programme" data-shared={archive ? undefined : "programme"}
          aria-label={archive ? "Film archive" : "Film programme"}>
          {archive ? (
            <div className="project-archive" data-tile="film-archive">
              <h2>{project.title}</h2>
              <p>Archive stills</p>
              <div className="project-archive-thumbs">
                {stills.map((media, index) => (
                  <button
                    key={media.id}
                    ref={index === frame ? archiveTarget : undefined}
                    type="button"
                    aria-label={`View archive still ${index + 1}`}
                    aria-pressed={index === frame}
                    onClick={() => changeProject(() => setFrame(index))}
                  >
                    <ProjectMedia media={media} />
                  </button>
                ))}
              </div>
              <button type="button" className="project-text-link" onClick={toggleArchive}>Back to film</button>
            </div>
          ) : (
            <>
              {videoPage?.intro ? <p className="project-programme-intro" data-tile="film-intro">{videoPage.intro}</p> : null}
              <div className="project-programme-list">
                {projects.map((item, index) => (
                  <Link
                    className="project-programme-item"
                    data-tile={`film-${item.id}`}
                    data-shared={`film-${item.id}`}
                    data-upload={item.videoSource === "upload"}
                    prefetch={false}
                    href={videoPath(item)}
                    key={item.id}
                    onNavigate={detail ? undefined : (event) => {
                      event.preventDefault();
                      selectFilm({ index });
                    }}
                    aria-current={selected === index ? "true" : undefined}
                  >
                    <ProgrammeStill item={item} />
                    <span className="project-programme-title">
                      <span>{item.title}{selected === index ? " " : ""}</span>
                      {item.year ? <small>{item.year}</small> : null}
                    </span>
                  </Link>
                ))}
              </div>
              <div className="project-programme-links" data-tile="film-links">
                {stills.length ? (
                  <button ref={archiveTarget} type="button" className="project-text-link" onClick={toggleArchive}>
                    Archive stills <span aria-hidden="true">↗</span>
                  </button>
                ) : null}
                <Link href={detail ? indexLink : videoPath(project)} transitionTypes={detail ? ["folio-credits", "folio-back"] : ["folio-credits"]}>
                  {detail ? "Hide details" : "Film details"}
                </Link>
              </div>
            </>
          )}
        </aside>
      </div>
      <ProjectBand label="Films" index={current} count={count}
        onPrevious={detail && !archive ? videoPath(projects[previous]) : () => step(-1)}
        onNext={detail && !archive ? videoPath(projects[next]) : () => step(1)} />
    </main>
  );
}
