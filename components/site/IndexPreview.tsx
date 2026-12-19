"use client";

import { useEffect, useState } from "react";
import { HOME_SECTIONS, contactPortrait } from "@/lib/site/homepage";
import type { IndexDestination, IndexPreviews } from "@/lib/site/index-previews";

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

  const src = preview && ready[preview];
  // Finish the current push, then take the latest target. A move between
  // links never inserts an empty pane, and rapid input cannot pile up exits.
  if (!swap && preview !== (shown?.destination ?? null)) {
    if (preview && src) setSwap({ next: { destination: preview, src } });
    else if (!preview) setSwap({ next: null });
  }

  return (
    <div
      key={shown?.destination ?? "empty"}
      className="index-preview-track"
      data-pushing={swap ? (swap.next ? "forward" : "back") : undefined}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget || !swap) return;
        setShown(swap.next);
        setSwap(null);
      }}
    >
      {[shown, ...(swap ? [swap.next] : [])].map((pane) => (
        <div
          key={pane?.destination ?? "empty"}
          className="index-preview-pane"
          data-destination={pane?.destination}
          style={pane ? { backgroundImage: `url(${JSON.stringify(pane.src)})` } : undefined}
        >
          {!pane && swap && <canvas ref={copyPrint} />}
        </div>
      ))}
    </div>
  );
}
