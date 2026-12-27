"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate } from "motion/mini";
import { HOME_SECTIONS, contactPortrait } from "@/lib/site/homepage";
import type { IndexDestination, IndexPreviews } from "@/lib/site/index-previews";
import { sceneMove, sceneTiming } from "./scene-motion";

type Pane = { destination: IndexDestination; src: string } | null;

// Use the exact visible print for route departures and for the moving half
// of a push. At rest the window is transparent over the live gallery.
export function copyPrint(target: HTMLCanvasElement | null) {
  const viewport = target?.closest(".index-preview, .index-window, .index-shade");
  const row = viewport?.matches(".index-window, .index-preview") && document.querySelector<HTMLCanvasElement>(".entrance canvas.index-plate");
  const source = row && row.clientWidth ? row : document.querySelector<HTMLCanvasElement>(".entrance canvas.plate");
  if (!target || !source || !viewport || getComputedStyle(source).visibility !== "visible") return;
  const plate = source.getBoundingClientRect();
  const frame = viewport.getBoundingClientRect();
  if (!plate.width || !plate.height || !viewport.clientWidth || !viewport.clientHeight) return;
  const sx = source.width / plate.width;
  const sy = source.height / plate.height;
  target.width = Math.round(viewport.clientWidth * sx);
  target.height = Math.round(viewport.clientHeight * sy);
  const ctx = target.getContext("2d");
  if (!ctx) return;
  if (viewport.matches(".index-top")) {
    ctx.drawImage(source, 0, 0);
    return;
  }
  // While the rail is opening, the row hasn't reached its final screen
  // position yet. The print's offset within that row is already known.
  const left = source === row && viewport.matches(".index-preview")
    ? viewport.closest(".index-window")!.getBoundingClientRect().left : plate.left;
  ctx.drawImage(source, (left - frame.left - viewport.clientLeft) * sx,
    (plate.top - frame.top - viewport.clientTop) * sy);
}

export function IndexPreview({ preview, sources, photograph, gallery, onDestination }: {
  preview: IndexDestination | null;
  sources: Promise<IndexPreviews | null>;
  photograph?: string;
  gallery?: boolean;
  onDestination?: (destination: IndexDestination | null) => void;
}) {
  const [ready, setReady] = useState<Partial<Record<IndexDestination, string>>>({});
  const [shown, setShown] = useState<Pane>(null);
  const [swap, setSwap] = useState<{ next: Pane } | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const active = useRef<ReturnType<typeof animate> | null>(null);
  const pace = useRef({ last: -Infinity, duration: .5 });

  useEffect(() => {
    let live = true;
    // Decode before a pane can enter. An unavailable override falls through
    // without briefly replacing the current print with an empty rectangle.
    async function decode(destination: string, candidates: string[]) {
      for (const src of candidates) {
        const image = new Image();
        image.src = src;
        try {
          await image.decode();
        } catch {
          if (!live) return;
          continue;
        }
        if (live) setReady(previous => ({ ...previous, [destination]: src }));
        return;
      }
    }
    void decode("/contact", [contactPortrait]);
    void sources.then(previews => {
      if (!live) return;
      for (const { href } of HOME_SECTIONS) {
        const candidates = previews?.[href] ?? [contactPortrait];
        void decode(href, href === "/" && photograph ? [photograph, ...candidates] : candidates);
      }
    });
    return () => { live = false; };
  }, [sources, photograph]);

  const { x, y, reverse } = sceneMove(shown?.destination ?? "/", swap?.next?.destination ?? "/", !swap?.next);
  // Only the next slide adopts the latest input pace. Changing playback
  // speed mid-push makes a quick sweep across the rail look like a jump.
  useLayoutEffect(() => {
    if (!preview && !Number.isFinite(pace.current.last)) return;
    const now = performance.now();
    const interval = now - pace.current.last;
    const limit = active.current ? .26 : .49 + Math.random() * .09;
    pace.current = { last: now, duration: Math.min(limit, Math.max(.16, interval * .0011)) };
  }, [preview]);

  const destination = (swap ? swap.next : shown)?.destination ?? null;
  useLayoutEffect(() => {
    onDestination?.(destination);
  }, [destination, onDestination]);

  useLayoutEffect(() => {
    const row = track.current;
    if (!row || !swap) return;
    const reveal = ["inset(50%)", "inset(0%)"];
    const timing = { ...sceneTiming, duration: pace.current.duration };
    // Moving one track keeps the edges together for the whole push, even
    // with fractional frame sizes. Photography opens inside that same frame.
    const animation = x || y
      ? animate(row, { transform: ["translate(0%, 0%)", `translate(${-100 * x}%, ${-100 * y}%)`] }, timing)
      : animate(row.children[reverse ? 0 : 1], { clipPath: reverse ? reveal.reverse() : reveal }, timing);
    active.current = animation;
    void animation.finished.then(() => {
      if (active.current !== animation) return;
      setShown(swap.next);
      setSwap(null);
    });
    return () => { active.current = null; animation.cancel(); };
  }, [swap, reverse, x, y]);

  const src = preview && ready[preview];
  // The prop is the only pending destination. Returning to the live page
  // follows the same rule as another link: finish, then read the latest.
  if (!swap && preview !== (shown?.destination ?? null) && (!preview || src)) {
    const next = preview && src ? { destination: preview, src } : null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setShown(next);
    else setSwap({ next });
  }

  return (
    <div
      key={shown?.destination ?? "empty"}
      ref={track}
      className="index-preview-track"
      data-pushing={swap ? (reverse ? "back" : "forward") : undefined}
    >
      {[shown, ...(swap ? [swap.next] : [])].map((pane, index) => (
        <div
          key={pane?.destination ?? "empty"}
          className="index-preview-pane"
          data-destination={pane?.destination}
          style={{
            backgroundImage: pane ? `url(${JSON.stringify(pane.src)})` : undefined,
            translate: index ? `${100 * x}% ${100 * y}%` : undefined,
          }}
        >
          {gallery && swap && !pane && <canvas ref={copyPrint} />}
        </div>
      ))}
    </div>
  );
}
