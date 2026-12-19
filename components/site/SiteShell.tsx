"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ViewTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { stagger, useAnimate, useReducedMotion } from "motion/react";
import { MusicToggle, SoundControls } from "../site-audio/SoundControls";
import type { IndexDestination, IndexPreviews } from "@/lib/site/index-previews";
import { galleryLink } from "@/lib/gallery/model";
import { useGallerySession } from "./GallerySession";
import { siteLinks, SiteNavigation } from "./SiteNavigation";
import { IndexPreview } from "./IndexPreview";

function IndexMark() {
  return (
    <svg className="index-mark" aria-hidden viewBox="0 0 16 16" width="16" height="16">
      <path d="M2 8H14M8 2V14" fill="none" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

function IndexLabel({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return <span>{label}{pending && <small role="status"> …<span className="sr-only">Loading</span></small>}</span>;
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
    search = path === "/blog" ? params.toString() : "",
    router = useRouter(),
    home = path === "/";
  const { position, save } = useGallerySession();
  const [dialog, animate] = useAnimate<HTMLDialogElement>();
  const reduced = useReducedMotion();
  const [previews, setPreviews] = useState<Promise<IndexPreviews | null> | null>(null);
  const [hovered, setHovered] = useState<IndexDestination | null>(null);
  const [focused, setFocused] = useState<IndexDestination | null>(null);
  const lastScroll = useRef(0);
  const back = position.current ? galleryLink(position.current, position.variant) : "/";
  const parent = path.match(/^\/(video|fashion|blog|photos)\//)?.[1];
  const close = parent && !position.current ? `/${parent}` : back;
  const open = useCallback(() => {
    if (!dialog.current || dialog.current.open) return;
    setHovered(null);
    setFocused(null);
    setPreviews(requestPreviews());
    dialog.current?.showModal();
    if (reduced) return;
    void animate(".index-mark", { rotate: [0, 45] }, { duration: 0.32, ease: [0.22, 0.73, 0.18, 1] });
    void animate(".index-destinations > span", { x: [-14, 0] },
      { duration: 0.36, delay: stagger(0.042, { startDelay: 0.08 }), ease: "easeOut" });
  }, [animate, dialog, reduced]);
  function dismiss() {
    dialog.current?.close();
  }
  useEffect(() => {
    const rememberScroll = () => { lastScroll.current = window.scrollY; };
    rememberScroll();
    window.addEventListener("scroll", rememberScroll, { passive: true });
    return () => window.removeEventListener("scroll", rememberScroll);
  }, []);
  useLayoutEffect(() => {
    // Keep Index present while Next fetches the destination. It closes in the
    // route commit, between the old and new captures, rather than on click.
    const element = dialog.current;
    element?.close();
    // The browser places both snapshots at the incoming pane's document
    // position. Keep the old snapshot aligned to its previous viewport.
    const nextScroll = window.scrollY;
    document.documentElement.style.setProperty("--folio-exit-y", `${nextScroll - lastScroll.current}px`);
    lastScroll.current = nextScroll;
    if (!home && element) {
      for (const name of ["--frame-x", "--frame-y", "--frame-line", "--index-shift"]) element.style.removeProperty(name);
    }
  }, [dialog, home, path, search]);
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
      if (e.key === "Escape" && !home && !document.fullscreenElement) router.push(close, { transitionTypes: ["folio-back"] });
    }
    anchor();
    window.addEventListener("hashchange", anchor);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", anchor);
      window.removeEventListener("keydown", key);
    };
  }, [home, path, router, close, open]);
  return (
    <div className={`portfolio ${home ? "entrance" : "interior"}`}>
      <a className="site-skip" href="#public-content">
        Skip to content
      </a>
      <header className="folio-head">
        <MusicToggle />
        {!home && (
          <Link className="folio-close" href={close} transitionTypes={["folio-back"]}>
            Close <span aria-hidden>×</span>
          </Link>
        )}
        <button className="open-index" aria-haspopup="dialog" onClick={open}>
          Index <IndexMark />
        </button>
      </header>
      <noscript>
        <SiteNavigation />
      </noscript>
      <ViewTransition name="folio-content" default="none" update="folio-push"
        onUpdate={() => () => document.documentElement.style.removeProperty("--folio-exit-y")}>
        <div id="public-content" tabIndex={-1} data-path={path} data-search={search || undefined}>
          {children}
        </div>
      </ViewTransition>
      <dialog className="folio-index" aria-label="Index" ref={dialog} onClose={() => { if (!dialog.current?.open) setPreviews(null); }}
        onCancel={(event) => { event.preventDefault(); dismiss(); }}>
        <button className="index-close" onClick={dismiss}>
          Close <IndexMark />
        </button>
        <SoundControls />
        <div className="index-row">
          <nav aria-label="Portfolio">
            <p>Index</p>
            <div
              onPointerLeave={() => setHovered(null)}
              onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null); }}
            >
              {siteLinks.map(({ label, href }) => (
                <Link
                  key={href}
                  href={href}
                  prefetch={false}
                  aria-current={path === href || path.startsWith(href + "/") ? "page" : undefined}
                  className="index-destinations"
                  onNavigate={() => { if (path === href && !search) dismiss(); }}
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
                  <IndexLabel label={label} />
                </Link>
              ))}
            </div>
            <Link
              href={position.variant === "A" ? "/?variant=A" : "/"}
              transitionTypes={["folio-back"]}
              onNavigate={() => {
                save({ variant: position.variant });
                if (home) {
                  dismiss();
                  window.dispatchEvent(new Event("gallery:first"));
                }
              }}
            >
              First photograph ↖
            </Link>
          </nav>
          <div className="index-preview" aria-hidden="true">
            {previews && <IndexPreview preview={hovered ?? focused} sources={previews} />}
          </div>
        </div>
        {home ? (
          <button className="index-back" onClick={dismiss}>
            Back to photograph ↘
          </button>
        ) : (
          <Link className="index-back" href={back} transitionTypes={["folio-back"]}>
            Back to photograph ↘
          </Link>
        )}
      </dialog>
    </div>
  );
}
