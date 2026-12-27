import { flushSync } from "react-dom";
import { animateScene, nameTiles } from "./scene-motion";

let current: ViewTransition | undefined;

// A collection switch follows the site's stagger. Only a directional gesture
// through a sequence of looks moves as a single horizontal strip.
export function changeProject(update: () => void, direction?: 1 | -1) {
  if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  current?.skipTransition();
  const root = document.documentElement;
  root.dataset.projectPush = "tiles";
  nameTiles();
  const transition = document.startViewTransition(() => {
    flushSync(update);
    nameTiles();
  });
  current = transition;
  let clear: ReturnType<typeof animateScene>;
  void transition.ready.then(() => {
    if (current === transition) clear = animateScene(false, direction);
  }, () => { /* Superseded by another selection before capture. */ });
  void transition.finished.finally(() => {
    clear?.();
    if (current === transition) {
      delete root.dataset.projectPush;
      nameTiles();
      current = undefined;
    }
  });
}
