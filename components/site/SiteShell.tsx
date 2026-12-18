"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { motion, stagger, useAnimate, useReducedMotion } from "motion/react";
import { MusicToggle, SoundControls } from "../site-audio/SoundControls";
import { paletteStyle } from "@/lib/site/palette-style";
import type { PagePalette } from "@/lib/site/page-palette";
import { galleryLink } from "@/lib/gallery/model";
import { useGallerySession } from "./GallerySession";
import { siteLinks, SiteNavigation } from "./SiteNavigation";

function IndexMark() {
  return (
    <svg className="index-mark" aria-hidden viewBox="0 0 16 16" width="16" height="16">
      <path d="M2 8H14M8 2V14" fill="none" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

export function SiteShell({
  children,
  previews = {},
  palette = null,
}: {
  children: ReactNode;
  previews?: Record<string, string | undefined>;
  palette?: PagePalette | null;
}) {
  const path = usePathname(),
    router = useRouter(),
    home = path === "/";
  const { position, save } = useGallerySession();
  const [dialog, animate] = useAnimate<HTMLDialogElement>();
  const reduced = useReducedMotion();
  const [preview, setPreview] = useState<string>();
  const back = position.current ? galleryLink(position.current, position.variant) : "/";
  const parent = path.match(/^\/(video|fashion|blog|photos)\//)?.[1];
  const close = parent && !position.current ? `/${parent}` : back;
  const open = useCallback(() => {
    setPreview(undefined);
    dialog.current?.showModal();
    if (reduced) return;
    void animate(".index-mark", { rotate: [0, 45] }, { duration: 0.32, ease: [0.22, 0.73, 0.18, 1] });
    void animate(".index-row", { opacity: [0.35, 1], x: [-6, 0] }, { duration: 0.22, ease: "easeOut" });
    void animate(".index-row nav", { clipPath: ["inset(0% 100% 0% 0%)", "inset(0% 0% 0% 0%)"] },
      { duration: 0.48, ease: [0.22, 0.73, 0.18, 1] });
    void animate(".index-row nav a", { opacity: [0, 1], x: [-18, 0] },
      { duration: 0.36, delay: stagger(0.042, { startDelay: 0.08 }), ease: "easeOut" });
  }, [animate, dialog, reduced]);
  async function dismiss() {
    if (!reduced) {
      void animate(".index-mark", { rotate: 0 }, { duration: 0.19, ease: "easeInOut" });
      await animate(".index-row", { opacity: 0, x: -18 }, { duration: 0.19, ease: "easeIn" });
    }
    dialog.current?.close();
  }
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
      if (e.key === "Escape" && !home && !document.fullscreenElement) router.push(close);
    }
    anchor();
    window.addEventListener("hashchange", anchor);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", anchor);
      window.removeEventListener("keydown", key);
    };
  }, [home, path, router, close, open]);
  const image =
    preview === "/contact"
      ? "/portfolio/contact-flowers.jpg"
      : preview && !(home && preview === "/photos")
        ? previews[preview]
        : undefined;
  return (
    <div className={`portfolio ${home ? "entrance" : "interior"}`} style={paletteStyle(palette)}>
      <a className="site-skip" href="#public-content">
        Skip to content
      </a>
      <header className="folio-head">
        <MusicToggle />
        <button className="open-index" aria-haspopup="dialog" onClick={open}>
          Index <IndexMark />
        </button>
        {!home && (
          <Link className="folio-close" href={close}>
            Close <span aria-hidden>×</span>
          </Link>
        )}
      </header>
      <noscript>
        <SiteNavigation />
      </noscript>
      <div id="public-content" tabIndex={-1}>
        {children}
      </div>
      <dialog className="folio-index" aria-label="Index" ref={dialog} onClose={() => setPreview(undefined)}
        onCancel={(event) => { event.preventDefault(); void dismiss(); }}>
        <button className="index-close" onClick={dismiss}>
          Close <IndexMark />
        </button>
        <SoundControls />
        <div className="index-row">
          <nav aria-label="Portfolio" onMouseLeave={() => setPreview(undefined)}>
            <p>Index</p>
            <div>
              {siteLinks.map(({ label, href }) => (
                <Link
                  key={href}
                  href={href}
                  prefetch={false}
                  aria-current={path === href || path.startsWith(href + "/") ? "page" : undefined}
                  onClick={() => dialog.current?.close()}
                  onMouseEnter={() => setPreview(href)}
                  onFocus={() => setPreview(href)}
                >
                  {label}
                </Link>
              ))}
            </div>
            <Link
              href={position.variant === "A" ? "/?variant=A" : "/"}
              onClick={() => {
                save({ variant: position.variant });
                dialog.current?.close();
                if (home) window.dispatchEvent(new Event("gallery:first"));
              }}
            >
              First photograph ↖
            </Link>
          </nav>
          {image && (
            <motion.div
              key={image}
              initial={reduced ? false : { opacity: 0, clipPath: "inset(0% 8% 0% 0%)" }}
              animate={{ opacity: 1, clipPath: "inset(0% 0% 0% 0%)" }}
              className="index-preview"
              style={{ backgroundImage: `url(${JSON.stringify(image)})` }}
            />
          )}
        </div>
        {home ? (
          <button className="index-back" onClick={dismiss}>
            Back to photograph ↘
          </button>
        ) : (
          <Link className="index-back" href={back} onClick={() => dialog.current?.close()}>
            Back to photograph ↘
          </Link>
        )}
      </dialog>
    </div>
  );
}
