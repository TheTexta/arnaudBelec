"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate } from "motion/mini";
import { HOME_SECTIONS, contactPortrait } from "@/lib/site/homepage";
import type { IndexDestination, IndexPreviews } from "@/lib/site/index-previews";
import { sceneMove, sceneTiming } from "./scene-motion";

type Pane = { destination: IndexDestination; src: string } | null;

// Copy only the visible portion of the paused gallery, including the Index
// offset. The surrounding exposures stay fixed on the original canvas.
function copyPrint(target: HTMLCanvasElement | null) {
  const source = document.querySelector<HTMLCanvasElement>(".entrance canvas.plate");
  const viewport = target?.closest(".index-preview");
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
  ctx.drawImage(source, (plate.left - frame.left) * sx, (plate.top - frame.top) * sy);
  ctx.fillStyle = "#140c061a";
  ctx.fillRect(0, 0, target.width, target.height);
}

export function IndexPreview({ preview, sources }: { preview: IndexDestination | null; sources: Promise<IndexPreviews | null> }) {
  const [ready, setReady] = useState<Partial<Record<IndexDestination, string>>>({});
  const [shown, setShown] = useState<Pane>(null);
  const [swap, setSwap] = useState<{ next: Pane } | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const active = useRef<ReturnType<typeof animate> | null>(null);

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
      for (const { href } of HOME_SECTIONS) void decode(href, previews?.[href] ?? [contactPortrait]);
    });
    return () => { live = false; };
  }, [sources]);

  const { x, y, reverse } = sceneMove(shown?.destination ?? "/", swap?.next?.destination ?? "/", !swap?.next);
  useLayoutEffect(() => {
    const row = track.current;
    if (!row || !swap) return;
    const reveal = ["inset(50%)", "inset(0%)"];
    // Moving one track keeps the edges together for the whole push, even
    // with fractional frame sizes. Photography opens inside that same frame.
    const animation = x || y
      ? animate(row, { transform: ["translate(0%, 0%)", `translate(${-100 * x}%, ${-100 * y}%)`] }, sceneTiming)
      : animate(row.children[reverse ? 0 : 1], { clipPath: reverse ? reveal.reverse() : reveal }, sceneTiming);
    active.current = animation;
    void animation.finished.then(() => {
      if (active.current !== animation) return;
      setShown(swap.next);
      setSwap(null);
    });
    return () => { active.current = null; animation.cancel(); };
  }, [swap, reverse, x, y]);

  useLayoutEffect(() => {
    // A superseded pane gets at most 188 ms to clear the frame. The latest
    // selection still gets the full transition, without a cut between axes.
    if (active.current) active.current.speed = preview === (swap?.next?.destination ?? null) ? 1 : 4;
  }, [preview, swap]);

  const src = preview && ready[preview];
  // Finish the current push, then take the latest target. A move between
  // links never inserts an empty pane, and rapid input cannot pile up exits.
  if (!swap && preview !== (shown?.destination ?? null)) {
    if (!preview || src) {
      const next = preview && src ? { destination: preview, src } : null;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setShown(next);
      else setSwap({ next });
    }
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
          {!pane && swap && <canvas ref={copyPrint} />}
        </div>
      ))}
    </div>
  );
}
