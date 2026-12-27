"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ViewTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MusicToggle } from "../site-audio/SoundControls";
import type { IndexDestination, IndexPreviews } from "@/lib/site/index-previews";
import { galleryLink } from "@/lib/gallery/model";
import { songName } from "@/lib/gallery/song";
import { IndexGallery, useGallerySession } from "./GallerySession";
import { siteLinks, SiteNavigation } from "./SiteNavigation";
import { copyPrint, IndexPreview } from "./IndexPreview";
import { animateScene, nameTiles } from "./scene-motion";

function IndexMark() {
  return (
    <svg className="index-mark" aria-hidden viewBox="0 0 16 16" width="16" height="16">
      <path d="M2 8H14M8 2V14" fill="none" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

async function requestPreviews(): Promise<IndexPreviews | null> {
  try {
    const response = await fetch("/api/index-previews", { signal: AbortSignal.timeout(8000) });
    return response.ok ? await response.json() as IndexPreviews : null;
  } catch {
    return null;
  }
}

export function SiteShell({ children }: { children: ReactNode }) {
  const path = usePathname(),
    params = useSearchParams(),
    search = path === "/blog" ? params.toString() : path === "/video" ? params.get("film") ?? "" : "",
    router = useRouter(),
    home = path === "/";
  const { position } = useGallerySession();
  const [indexRow, setIndexRow] = useState<HTMLDivElement | null>(null);
  const [indexControls, setIndexControls] = useState<HTMLDivElement | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [previews, setPreviews] = useState<Promise<IndexPreviews | null> | null>(null);
  const [hovered, setHovered] = useState<IndexDestination | null>(null);
  const [focused, setFocused] = useState<IndexDestination | null>(null);
  const [highlighted, setHighlighted] = useState<IndexDestination | null>(null);
  const currentSection = siteLinks.find(({ href }) => path === href || path.startsWith(href + "/"))?.href;
  const target = hovered ?? focused;
  const preview = target === currentSection ? null : target;
  const pin = songName(params.get("palette"));
  const [override, setOverride] = useState(pin);
  if (home && override !== pin) setOverride(pin);
  const track = override ?? position.song ?? "midnight";
  const previous = useRef(path);
  const changed = useRef(false);
  const runway = useRef(false);
  const gallery = position.current ? galleryLink(position.current, position.variant) : "/";
  const back = override ? `${gallery}${position.current ? "&" : "?"}palette=${override}` : gallery;
  const parent = path.match(/^\/(video|fashion|blog)\//)?.[1];
  const escapeTarget = parent && !position.current ? `/${parent}` : back;
  const open = useCallback(() => {
    if (!dialog.current || dialog.current.open) return;
    setHovered(null);
    setFocused(null);
    setHighlighted(null);
    setPreviews(requestPreviews());
    delete dialog.current.dataset.dismissing;
    dialog.current.parentElement?.style.setProperty("--index-time", `${385 + Math.round(Math.random() * 65)}ms`);
    dialog.current.showModal();
    nameTiles();
  }, []);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (home || !previews || !element) return;
    const row = document.querySelector<HTMLElement>("#public-content :is(.project-centre,.editorial-spread)");
    if (!row) return;
    const media = row.parentElement?.querySelector<HTMLElement>(".ab-journal-media");
    const fit = () => {
      const bounds = row.getBoundingClientRect();
      const top = Math.max(0, bounds.top + row.clientTop);
      // A long entry continues below the opening spread. Follow its visible
      // artwork without moving the reader back to the top of the page.
      const bottom = media?.getBoundingClientRect().bottom ?? bounds.bottom;
      const height = Math.min(innerHeight, bottom - row.clientTop) - top;
      const visible = media && bounds.bottom <= 0 ? media : row;
      const tile = Array.from(visible.querySelectorAll<HTMLElement>(".project-theatre, [data-tile]"))
        .map(node => node.getBoundingClientRect())
        .find(rect => rect.width && rect.bottom > 0 && Math.abs(rect.left - bounds.left) < 1);
      element.style.setProperty("--frame-y", `${top}px`);
      element.style.setProperty("--frame-h", `${height}px`);
      element.style.setProperty("--tile-width", `${tile?.width || row.clientWidth}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    if (media) observer.observe(media);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [home, previews]);
  const dismiss = useCallback(() => {
    const element = dialog.current;
    if (!element?.open) return;
    // Only slide back on the same page. Route transitions already own the
    // outgoing tiles, including the rail and its header.
    element.dataset.dismissing = "";
    element.close();
    const exit = element.getAnimations().find(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === "display");
    const clear = () => { if (!element.open) delete element.dataset.dismissing; };
    if (exit) void exit.finished.then(clear, clear);
    else clear();
    nameTiles();
  }, []);
  const indexGallery = useMemo(() => indexRow && indexControls && { row: indexRow, controls: indexControls, dismiss },
    [indexRow, indexControls, dismiss]);
  useLayoutEffect(() => {
    const element = dialog.current;
    changed.current = previous.current !== path + search;
    previous.current = path + search;
    runway.current = !!element?.open && path === "/fashion" && matchMedia("(max-width: 740px) and (min-height: 520px), (max-aspect-ratio: 4/5)").matches;
    element?.close();
    for (const name of ["--frame-x", "--frame-y", "--frame-h", "--tile-width"]) element?.style.removeProperty(name);
    nameTiles();
    const content = document.getElementById("public-content");
    if (!content) return;
    const observer = new MutationObserver(() => {
      if (!element?.open) nameTiles();
    });
    observer.observe(content, { childList: true, subtree: true });
    window.addEventListener("resize", nameTiles);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", nameTiles);
    };
  }, [home, path, search]);
  useEffect(() => {
    function anchor() {
      if (location.hash === "#contact" && path !== "/contact") router.replace("/contact");
    }
    function key(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.isComposing ||
        e.repeat ||
        document.querySelector("dialog[open],:popover-open,.signature") ||
        (e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      if (e.key.toLowerCase() === "i") open();
      if (e.key === "Escape" && !home && !document.fullscreenElement) router.push(escapeTarget, { transitionTypes: ["folio-back"] });
    }
    anchor();
    window.addEventListener("hashchange", anchor);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", anchor);
      window.removeEventListener("keydown", key);
    };
  }, [home, path, router, escapeTarget, open]);
  return (
    <div data-palette={track} data-pinned={override || undefined} className={`portfolio ${home ? "entrance" : "interior"}`}>
      <a className="site-skip" href="#public-content">
        Skip to content
      </a>
      <header className="folio-head">
        <button className="open-index" aria-haspopup="dialog" onClick={open}>
          Index <IndexMark />
        </button>
        <MusicToggle />
      </header>
      <noscript>
        <SiteNavigation />
      </noscript>
      <ViewTransition name="folio-content" default="none" update="auto"
        onUpdate={(_, types) => {
          if (!changed.current) return;
          changed.current = false;
          const direction = types.includes("folio-next") ? 1 : types.includes("folio-previous") ? -1 : undefined;
          return animateScene(runway.current, direction, path);
        }}>
        <div id="public-content" tabIndex={-1} data-path={path} data-search={search || undefined}>
          <IndexGallery value={indexGallery}>{children}</IndexGallery>
        </div>
      </ViewTransition>
      <dialog className="folio-index" aria-label="Index" ref={dialog} onClose={() => { if (!dialog.current?.open) setPreviews(null); }}
        onClick={(event) => {
          if (event.target instanceof Element && !event.target.closest("nav,button,a,.folio-audio,.gallery-stepper")) dismiss();
        }}
        onCancel={(event) => { event.preventDefault(); dismiss(); }}>
        <header className="folio-head">
          <button className="index-close" onClick={dismiss}>Close <IndexMark /></button>
          {previews && <MusicToggle />}
        </header>
        <div className="index-shade index-top" data-tile="upper-light">
          {home && <canvas className="departing-print" aria-hidden />}
        </div>
        <div className="index-row" ref={setIndexRow}>
          <nav aria-label="Portfolio" data-tile="navigation">
            <div
              onPointerLeave={() => setHovered(null)}
              onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null); }}
            >
              {siteLinks.map(({ label, href }) => (
                <Link
                  key={href}
                  href={href === "/" ? back : href}
                  prefetch={false}
                  aria-current={href === currentSection ? "page" : undefined}
                  data-previewing={href === highlighted || undefined}
                  className="index-destinations"
                  onNavigate={(event) => {
                    if (href === path && !search) {
                      event.preventDefault();
                      dismiss();
                    } else if (home) {
                      // The plate lives below the modal. Include its visible crop
                      // in the outgoing tile even on touch, where no hover ran.
                      dialog.current?.querySelectorAll<HTMLCanvasElement>(".departing-print").forEach(copyPrint);
                    }
                  }}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== "touch") setHovered(href);
                  }}
                  onFocus={(event) => {
                    if (event.currentTarget.matches(":focus-visible")) {
                      setFocused(href);
                      setHovered(null);
                    } else setFocused(null);
                  }}
                >
                  <span>{label}</span>
                </Link>
              ))}
            </div>
          </nav>
          <div className="index-window" aria-hidden="true" data-tile="print">
            {home && previews && <canvas className="departing-print" />}
            <div className="index-preview">
              {previews && <IndexPreview preview={preview} gallery={home} onDestination={setHighlighted} sources={previews} photograph={position.print?.src} />}
            </div>
          </div>
        </div>
        <div className="index-shade index-bottom" data-tile="lower-light">
          {home && previews && <canvas className="departing-print" aria-hidden />}
        </div>
        {home && previews && <div ref={setIndexControls} />}
      </dialog>
    </div>
  );
}
