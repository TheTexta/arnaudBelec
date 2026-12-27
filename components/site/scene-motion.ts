import { duration, lock, pushPlan } from "@/lib/gallery/motion";

export const sceneTiming = { duration: 0.75, ease: [0.31, 0.33, 0.65, 0.77] } as const;

// Photography is the origin. Detail routes inherit their section.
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

let tileNames = new Set<string>();
let outgoing = new Set<string>();
let identity = new Map<string, string>();
let previousIdentity = new Map<string, string>();

// Assign names before React captures a route. Bands and central panes keep
// their identity, and any additional tiles enter or leave independently.
export function nameTiles() {
  const active = document.querySelector(".folio-index[open]") ?? document.getElementById("public-content");
  if (!active) return;
  const mobile = matchMedia("(max-width: 760px), (max-aspect-ratio: 4/5)").matches;
  // Match the full programme to the print. Matching one row would stretch its text.
  const bands = '[data-tile="upper-light"],[data-tile="lower-light"],';
  const selector = active.querySelector(".project-films") && !document.documentElement.dataset.projectPush
    ? bands + ".project-theatre,.project-programme"
    : mobile && active.querySelector(".runway-first")
      ? bands + ".runway-first,.runway-rest"
      : mobile && active.querySelector(".runway-detail")
        ? bands + ".runway-detail,.project-looks"
        : active.querySelector(".runway-grid")
          ? bands + ".runway-grid,.project-looks"
          : "[data-tile]";
  const nodes = Array.from(active.querySelectorAll<HTMLElement>(selector));
  if (active.matches(".interior .folio-index")) {
    // The dialog's band regions are transparent. Pair the actual header
    // and footer with the next page, leaving the menu and preview on top.
    for (const key of ["upper-light", "lower-light"]) {
      const band = document.querySelector<HTMLElement>(`#public-content [data-tile="${key}"]`);
      const index = nodes.findIndex(node => node.dataset.tile === key);
      if (band && index !== -1) nodes[index] = band;
    }
  }
  // Match the Index by position, left on desktop and below the print on mobile.
  // Skip offscreen cells to avoid allocating GPU layers for them.
  const visible = new Set(nodes.map(node => ({node, rect: node.getBoundingClientRect()}))
    .filter(({node,rect}) => rect.width && rect.height && (node.matches(".index-row nav") ||
      (rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth)))
    .sort((a,b) => Math.round(a.rect.top - b.rect.top) || a.rect.left - b.rect.left)
    .map(({node}) => node));
  document.querySelectorAll<HTMLElement>("[data-scene]").forEach(node => {
    if (!visible.has(node)) delete node.dataset.scene;
  });
  let i = 0;
  const names = new Set<string>();
  const keys = new Map<string, string>();
  for (const node of visible) {
    const key = node.dataset.tile;
    const name = key === "upper-light" || key === "lower-light" || key === "edge" ? key : "pane-" + i++;
    if (node.dataset.scene !== name) {
      node.dataset.scene = name;
      node.style.setProperty("--scene-name", "folio-" + name);
    }
    names.add("folio-" + name);
    const shared = node.dataset.shared;
    if (shared) keys.set("folio-" + name, shared);
  }
  if ([...names].join() !== [...tileNames].join() || [...keys].join() !== [...identity].join()) {
    outgoing = tileNames;
    previousIdentity = identity;
  }
  tileNames = names;
  identity = keys;
}

export function animateScene(edgesFirst = false, direction?: 1 | -1, path?: string) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      typeof KeyframeEffect === "undefined" || !("pseudoElement" in KeyframeEffect.prototype)) return;
  const credits = CSS.supports("selector(:active-view-transition-type(folio-credits))") &&
    document.documentElement.matches(":active-view-transition-type(folio-credits)");
  const names = new Set(credits ? ["folio-credits"] : [...tileNames, ...outgoing]);
  outgoing = new Set();
  names.delete("folio-edge");
  const plans = pushPlan(names.size);
  const animations: Animation[] = [];
  // The text columns are narrower than the old print. Keep their type at
  // its intended size and extend the paper until the edges settle.
  for (const paper of document.querySelectorAll<HTMLElement>(".project-programme[data-scene], .editorial-paper[data-scene], .project-looks[data-scene]")) {
    const backgroundColor = getComputedStyle(paper).backgroundColor;
    animations.push(document.documentElement.animate(
      [{ objectFit: "none", backgroundColor }, { objectFit: "none", backgroundColor }],
      { duration, fill: "both", pseudoElement: `::view-transition-new(folio-${paper.dataset.scene})` },
    ));
  }
  // A text-only empty state has no panels to pair. Keep its original
  // directional entrance, including when the CMS is disabled.
  if (!tileNames.size && path) {
    const [x, y] = position(path);
    const transform = [`translate(${x * innerWidth}px, ${y * innerHeight}px)`, "translate(0px, 0px)"];
    animations.push(document.documentElement.animate({ transform }, {
      duration: sceneTiming.duration * 1000, fill: "both", pseudoElement: "::view-transition-new(folio-content)",
    }));
  }
  let i = 0;
  if (edgesFirst) {
    for (const animation of document.getAnimations()) {
      const effect = animation.effect as KeyframeEffect | null;
      if (effect?.pseudoElement?.startsWith("::view-transition-group(folio-")) {
        effect.updateTiming({ delay: 0, duration: duration - lock });
      }
    }
  }
  for (const name of names) {
    const plan = plans[i++];
    if (identity.has(name) && identity.get(name) === previousIdentity.get(name)) continue;
    const dx = edgesFirst ? 0 : direction ?? plan.dx;
    const dy = edgesFirst ? 1 : direction ? 0 : plan.dy;
    const delay = plan.delay + (edgesFirst ? duration - lock : 0);
    const offset = (sign: number) => "translate(" + dx * sign * 100 + "%," + dy * sign * 100 + "%)";
    for (const side of ["old", "new"]) {
      const pseudoElement = "::view-transition-" + side + "(" + name + ")";
      const transform = side === "new" ? [offset(1), offset(0)] : [offset(0), offset(-1)];
      animations.push(document.documentElement.animate({ transform }, {
        duration: plan.travel, delay, easing: "cubic-bezier(.3,.33,.64,.76)", fill: "both", pseudoElement,
      }));
    }
  }
  previousIdentity = identity;
  // Keep the transition alive until the last shared frame reaches its new bounds.
  animations.push(document.documentElement.animate({ opacity: [1, 1] }, {
    delay: lock, duration: duration - lock, pseudoElement: "::view-transition-group(folio-content)",
  }));
  const cancel = () => {
    animations.forEach(animation => animation.cancel());
    window.removeEventListener("resize", cancel);
  };
  window.addEventListener("resize", cancel, {once:true});
  return cancel;
}
