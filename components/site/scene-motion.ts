import { animate } from "motion/mini";

export const sceneTiming = { duration: 0.75, ease: [0.32, 0.08, 0.18, 1] } as const;

// The gallery and Photography share the origin. Detail routes inherit their section.
function position(path: string) {
  switch (path.split("/")[1]) {
    case "video": return [0, -1];
    case "fashion": return [1, 0];
    case "blog": return [0, 1];
    case "contact": return [-1, 0];
    default: return [0, 0];
  }
}

export function sceneMove(from: string, to: string, back = false) {
  const [oldX, oldY] = position(from);
  const [x, y] = position(to);
  // Cross-section moves follow the destination. Return along the original axis.
  const reverse = x === oldX && y === oldY ? back : !x && !y;
  return { x: reverse ? -oldX : x, y: reverse ? -oldY : y, reverse };
}

export function animateScene(
  { from, to, previousScroll, indexOpen }: { from: string; to: string; previousScroll: number; indexOpen: boolean },
  back: boolean,
) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("pseudoElement" in KeyframeEffect.prototype)) return;
  const { x, y, reverse } = sceneMove(from, to, back);
  const dx = x * window.innerWidth, dy = y * window.innerHeight;
  // Both snapshots sit at the new document position. Mask off the rest of a
  // long article so it can't slide into the viewport ahead of the next panel.
  const offset = window.scrollY - previousScroll;
  const mask = (scroll: number) => `inset(${scroll}px 0 calc(100% - ${scroll + innerHeight}px))`;
  const layer = (pseudoElement: string, frames: Parameters<typeof animate>[1]) => {
    const options = { ...sceneTiming, pseudoElement };
    return animate(document.documentElement, frames, options);
  };
  const centred = !x && !y;
  const oldMask = mask(previousScroll), newMask = mask(window.scrollY);
  // Scale around the visible centre, even on an archive taller than the screen.
  const origin = `50% ${window.scrollY + innerHeight / 2}px`;
  const zoom = { transformOrigin: [origin, origin], scale: reverse ? [1, 0] : [0, 1] };
  const animations = [
    layer("::view-transition-old(folio-content)", {
      transform: [`translate(0px, ${offset}px)`, `translate(${-dx}px, ${offset - dy}px)`],
      clipPath: [oldMask, oldMask],
      ...(centred && reverse && { ...zoom, zIndex: [1, 1] }),
    }),
    layer("::view-transition-new(folio-content)", {
      transform: [`translate(${dx}px, ${dy}px)`, "translate(0px, 0px)"],
      clipPath: [newMask, newMask],
      ...(centred && !reverse && zoom),
    }),
  ];
  if (indexOpen) {
    // Reveal the incoming archive through the Index without double-exposing
    // its print over the gallery. The Index row is centred in the viewport.
    const opening = (left: string, top: string, right: string, bottom: string) =>
      `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0,
        ${left} ${top}, ${right} ${top}, ${right} ${bottom}, ${left} ${bottom}, ${left} ${top})`;
    const frames = centred
      ? { clipPath: [opening("50%", "50%", "50%", "50%"), opening("0%", "calc(50% - 50dvh)", "100%", "calc(50% + 50dvh)")] }
      : { transform: ["translate(0px, 0px)", `translate(${-dx}px, ${-dy}px)`] };
    animations.push(layer("::view-transition-old(folio-index-row)", centred && reverse ? { scale: [1, 0] } : frames));
  }
  return () => animations.forEach(animation => animation.cancel());
}
