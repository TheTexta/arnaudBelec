"use client";

import { useEffect, useRef, useState, type CSSProperties, type TouchEvent } from "react";
import Link from "next/link";
import BlogContent from "@/app/blog/content";
import { paletteStyle } from "@/lib/site/palette-style";
import type { PublicMedia, PublicProject } from "@/lib/site/types";
import { SharedMedia } from "@/components/media/SharedMedia";
import { TurntableViewer } from "@/components/garment-viewer/TurntableViewer";
import { ProjectMedia } from "./ProjectMedia";
import { ProjectBand, projectLight } from "./ProjectControls";
import { changeProject } from "./project-transition";
import "./projects.css";
import "./fashion.css";

type Look = PublicMedia | NonNullable<PublicProject["sharedPlayback"]>;

const isNative = (item: Look): item is PublicMedia => "mimeType" in item;
const isImage = (item: Look): item is PublicMedia & { mimeType: `image/${string}` } =>
  isNative(item) && item.mimeType.startsWith("image/");
const fashionPath = (project: PublicProject) => `/fashion/${encodeURIComponent(project.slug)}`;
const ratio = (item?: Look) => item && isNative(item) && item.width && item.height ? item.width / item.height : 2 / 3;
function thumbnail(item: Look) {
  const url = isNative(item) ? (isImage(item) ? item.url : null) : item.poster;
  return url ? { backgroundImage: `url(${JSON.stringify(url)})` } : {};
}
// The five-look composition gives the opening photograph a wider editorial crop.
const fiveCrops = [.75, 2 / 3, .58, .562, .562];

function focusLook(control?: HTMLElement | null) {
  control?.focus({ preventScroll: true });
  if (control?.matches(":focus-visible")) {
    control.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" });
  }
}

function RunwayCarousel({ media, position, select, close }: {
  media: PublicMedia[];
  position: number;
  select: (index: number) => void;
  close: () => void;
}) {
  const touch = useRef<{ x: number; y: number } | null>(null);
  const current = useRef<HTMLButtonElement>(null);
  const index = (delta: number) => (position + delta + media.length) % media.length;

  useEffect(() => {
    current.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (document.querySelector("dialog[open]") || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        if (event.target instanceof Element && event.target.closest(".runway-slide")) {
          current.current?.focus({ preventScroll: true });
        }
        select(index(event.key === "ArrowLeft" ? -1 : 1));
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  function swipe(event: TouchEvent) {
    if (!touch.current) return;
    const { clientX, clientY } = event.changedTouches[0];
    const dx = clientX - touch.current.x;
    if (Math.abs(dx) > Math.max(38, Math.abs(clientY - touch.current.y))) select(index(dx < 0 ? 1 : -1));
    touch.current = null;
  }

  return (
    <div className="project-runway runway-carousel"
      onTouchStart={({ touches }) => {
        touch.current = touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY } : null;
      }}
      onTouchEnd={swipe}
      onTouchCancel={() => { touch.current = null; }}
    >
      {media.map((item, i) => {
        // Recycle the farthest (invisible) frame when crossing the end.
        const half = media.length / 2;
        const offset = (i - position + media.length + half) % media.length - half;
        return (
          <div key={item.id} data-tile={`look-${i}`} aria-hidden={offset !== 0} inert={offset !== 0}
            className="runway-slide" style={{ "--offset": offset, opacity: [1, .64, .36, .22][Math.abs(offset)] ?? 0 } as CSSProperties}>
            <ProjectMedia media={item} eager={offset === 0} />
          </div>
        );
      })}
      <button type="button" aria-label="View previous look" onClick={() => select(index(-1))} />
      <button type="button" aria-label="Return to all looks" ref={current} onClick={close} />
      <button type="button" aria-label="View next look" onClick={() => select(index(1))} />
    </div>
  );
}

export function ProjectFashion({ projects, preview = false, detail = false }: {
  projects: PublicProject[];
  preview?: boolean;
  detail?: boolean;
}) {
  const [position, setPosition] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const centre = useRef<HTMLDivElement>(null);
  const selectedLook = useRef<HTMLDivElement>(null);
  const notes = useRef<HTMLElement>(null);
  const project = projects[0];
  const start = useRef<{x:number; y:number} | null>(null);
  const candidates = [project.cover, project.sharedPlayback, project.film, ...project.gallery].filter(item => item != null);
  const media = [...new Map(candidates.map((item) => [item.id, item])).values()];
  const images = media.filter(isImage);
  const count = media.length;
  const photos = count > 0 && images.length === count;
  const portrait = photos && images.every((item) => ratio(item) < 1);
  const layout = portrait && count === 5 ? "five" : portrait && count === 10 && !project.turntableFrames.length ? "ten" : "flow";
  const carousel = expanded && layout === "ten";
  const grid = photos && !expanded && !preview;
  const next = (position + 1) % Math.max(count, 1);
  const previous = (position - 1 + count) % Math.max(count, 1);
  const aspect = (index: number) => layout === "five" ? fiveCrops[index] : ratio(media[index]);

  function selectFrame(index: number, direction?: 1 | -1) {
    if (carousel) return setPosition(index);
    changeProject(() => {
      setPosition(index);
      if (index !== position) selectedLook.current?.scrollTo(0, 0);
      if (grid) {
        centre.current?.scrollTo(0, 0);
        setExpanded(true);
        window.requestAnimationFrame(() => focusLook(notes.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')));
      }
    }, direction);
  }
  function close() {
    changeProject(() => {
      setExpanded(false);
      window.requestAnimationFrame(() => {
        const tile = centre.current?.querySelector(`[data-tile="look-${position}"]`);
        focusLook(tile?.querySelector<HTMLElement>("a, button"));
      });
    });
  }
  useEffect(() => {
    if (carousel || !count) return;
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey ||
          document.querySelector("dialog[open]") || document.fullscreenElement ||
          (event.target instanceof Element && event.target.closest("input,textarea,video,audio,.project-turntable,.film-player"))) return;
      if (event.key === "Escape" && expanded) {
        event.stopPropagation();
        close();
      } else if (count > 1 && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        const forward = event.key === "ArrowRight";
        selectFrame(forward ? next : previous, forward ? 1 : -1);
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  const information = (
          <section ref={notes} className="project-looks" data-tile="collection-notes" aria-label="Collection notes"
            style={paletteStyle(project.palette)}>
            <div className="project-fashion-copy">
              {project.year ? <p className="project-metadata">{project.year}</p> : null}
              <h2>{project.title}</h2>
              {project.excerpt ? <p>{project.excerpt}</p> : null}
              {project.credits ? <section className="project-credits"><h3>Credits</h3><p>{project.credits}</p></section> : null}
              {project.body?.root.children.length ? <BlogContent body={project.body} preview={preview} /> : null}
            </div>
            {!grid && count > 1 ? (
              <div className="project-look-strip" aria-label={`${project.title} looks`}>
                {media.map((item, index) => (
                  <button key={item.id} type="button" aria-label={`View look ${index + 1}`}
                    aria-pressed={position === index} onClick={() => selectFrame(index)}
                    style={{ flexGrow: aspect(index), ...thumbnail(item) }}
                  >{isImage(item) ? null : index + 1}</button>
                ))}
              </div>
            ) : null}
            <div className="project-collections">
              {projects.length > 1 && !expanded ? (
                <>
                  <p className="project-metadata">Other collections</p>
                  {projects.slice(1).map(item => (
                    <Link key={item.id} href={fashionPath(item)} className="project-collection-link">
                      {item.title}&nbsp;<span aria-hidden="true">↗</span>
                    </Link>
                  ))}
                </>
              ) : null}
              {expanded ? <button type="button" onClick={close}>All looks</button> :
                detail ? <Link href="/fashion" transitionTypes={["folio-back"]}>All fashion projects</Link> : null}
              {!detail && !preview ? <Link href={fashionPath(project)}>Collection details</Link> : null}
            </div>
          </section>
  );
  const tiles = grid && images.map((item, index) => (
    <div key={item.id} className="runway-tile" data-tile={`look-${index}`}
      onError={({ currentTarget: tile }) => {
        // The image can fail after focus has returned to its tile.
        if (tile.querySelector("button") === document.activeElement) {
          window.requestAnimationFrame(() => focusLook(tile.querySelector("a")));
        }
      }}
      style={{ "--ratio": ratio(item) } as CSSProperties}>
      <ProjectMedia media={item} eager={index === 0} />
      <button type="button" data-look={index} aria-label={`View look ${index + 1}`} onClick={() => selectFrame(index)} />
    </div>
  ));
  return (
    <main
      className={`project-spread project-fashion site-project-detail--fashion${preview ? " site-project-preview--fashion" : ""}`}
      style={projectLight(project)}
    >
      <div className="project-section-heading" data-tile="upper-light"><h1>Fashion</h1></div>
      {preview ? <p className="project-preview" role="status">Private preview. Unpublished changes are not visible on the public site.</p> : null}
      <div
        className="project-centre"
        ref={centre}
        data-layout={layout}
        data-view={carousel ? "carousel" : grid ? "grid" : "detail"}
        style={{ "--look-ratio": aspect(position), "--next-ratio": aspect(next) } as CSSProperties}
      >
        {!carousel && !(grid && layout === "five") && information}
        {carousel ? (
          <RunwayCarousel media={images} position={position} select={selectFrame} close={close} />
        ) : tiles && layout === "five" ? (
          <>
            <div className="runway-first">{tiles.slice(0, 2)}</div>
            <div className="runway-rest">
              <div className="runway-last">{tiles.slice(2)}</div>
              {information}
            </div>
          </>
        ) : grid ? (
          <section className="project-runway runway-grid" aria-label={`${project.title} looks`}>
            {tiles}
          </section>
        ) : (
          <section className="project-runway runway-detail" aria-label={`${project.title} — selected look`}
            onTouchStart={e => {
              start.current = e.touches.length === 1 && !(e.target as Element).closest(".project-turntable,.film-player")
                ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
            }}
            onTouchEnd={e => {
              if (!start.current || count < 2) return;
              const {clientX,clientY} = e.changedTouches[0];
              const dx = clientX - start.current.x;
              if (Math.abs(dx) > Math.max(38, Math.abs(clientY - start.current.y))) selectFrame(dx < 0 ? next : previous, dx < 0 ? 1 : -1);
              start.current = null;
            }}>
            <div className="project-light-slit" data-tile="left-light" aria-hidden="true" />
            <div ref={selectedLook} className="project-look" data-tile="selected-look">
              {media.map((item, index) => (
                <div className="project-look-frame" hidden={index !== position} key={item.id}>
                  {isNative(item)
                    ? (index === position || isImage(item) ? <ProjectMedia media={item} eager={index === 0} /> : null)
                    : index === position ? <figure className="site-project-media"><SharedMedia media={item} /></figure> : null}
                </div>
              ))}
              {!count && !project.turntableFrames.length ? (
                <p className="project-media-empty">Images and media for this project are not available yet.</p>
              ) : null}
              {project.turntableFrames.length ? (
                <section className="project-turntable">
                  <h3>Views</h3>
                  <TurntableViewer frames={project.turntableFrames} label={`${project.title} — garment views`} />
                </section>
              ) : null}
            </div>
            <div className="project-light-slit" data-tile="right-light" aria-hidden="true" />
            {count > 1 ? (
              <button className="project-look-next" type="button" data-tile="next-look"
                aria-label={`View next look, ${next + 1}`} onClick={() => selectFrame(next)}
                style={thumbnail(media[next])}>{isImage(media[next]) ? null : "Next look"}</button>
            ) : null}
          </section>
        )}
      </div>
      <ProjectBand label="Fashion" index={position} count={count}
        onPrevious={() => selectFrame(previous, -1)} onNext={() => selectFrame(next, 1)}
        summary={grid && layout === "ten" ? (
          <>
            <span className="runway-total">{count} photographs</span>
            <button type="button" className="runway-notes" onClick={() => notes.current?.scrollIntoView({
              behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "end",
            })}>Collection notes <span aria-hidden="true">↓</span></button>
          </>
        ) : null}
      >
        {carousel ? <button type="button" className="runway-close" onClick={close}>All looks</button> : null}
      </ProjectBand>
    </main>
  );
}
