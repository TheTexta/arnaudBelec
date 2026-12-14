"use client";

import { animate, stagger } from "motion/react";
import { useLayoutEffect, useRef } from "react";

// Keep the real media nodes, scroll containers and focus in place. Only
// expose the new selection; the initial page belongs to the route transition.
export function useDevelop<T extends HTMLElement>(selection: string | number, selector: string, kind: "type" | "print" = "print") {
  const scope = useRef<T>(null);
  const previous = useRef(selection);
  useLayoutEffect(() => {
    const changed = previous.current !== selection;
    previous.current = selection;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!scope.current || !changed || reduce.matches) return;
    const targets = Array.from(scope.current.querySelectorAll<HTMLElement>(selector)).slice(0, 8);
    if (!targets.length) return;
    const animation = animate(targets, kind === "type"
      ? { opacity: [0, 1], transform: ["translateY(0.44em)", "translateY(0)"] }
      : { opacity: [0.22, 1], clipPath: ["inset(0% 9% 0% 9%)", "inset(0% 0% 0% 0%)"] },
    { duration: kind === "type" ? 0.4 : 0.56, delay: stagger(0.042), ease: [0.2, 0.76, 0.18, 1] });
    const finish = () => animation.complete();
    reduce.addEventListener("change", finish);
    return () => {
      reduce.removeEventListener("change", finish);
      animation.cancel();
    };
  }, [selection, selector, kind]);
  return scope;
}
