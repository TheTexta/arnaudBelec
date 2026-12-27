"use client";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { signature } from "@/lib/gallery/ink";
import { smooth, type Frame } from "@/lib/gallery/layout";

export function Signature({ frame, plate, finish }: {
  frame?: Frame;
  plate: RefObject<HTMLCanvasElement | null>;
  finish: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    start = useRef<number>(0);
  useLayoutEffect(() => {
    const shell = canvas.current!.closest<HTMLElement>(".portfolio")!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const controls = shell.querySelectorAll<HTMLElement>(".folio-head,.gallery-controls,.site-skip");
    controls.forEach((el) => (el.inert = true));
    function skip(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !["Tab", "Enter", " ", "Escape"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      finish();
      if (e.key === "Tab") requestAnimationFrame(() => shell.querySelector<HTMLButtonElement>(".open-index")?.focus());
    }
    if (motion.matches) finish();
    const timeout = setTimeout(finish, 6500);
    motion.addEventListener("change", finish);
    window.addEventListener("keydown", skip, true);
    return () => {
      clearTimeout(timeout);
      motion.removeEventListener("change", finish);
      window.removeEventListener("keydown", skip, true);
      controls.forEach((el) => (el.inert = false));
      shell.style.removeProperty("--visibility");
    };
  }, [finish]);
  useEffect(() => {
    if (!frame) return;
    const node = canvas.current!,
      shell = node.closest<HTMLElement>(".portfolio")!;
    const ctx = node.getContext("2d");
    if (!ctx || !document.fonts) {
      finish();
      return;
    }
    let stopped = false,
      id = 0;
    document.fonts
      .load('400 120px "La Belle Aurore"', "Arnaud Belec")
      .then((fonts) => {
        if (stopped) return;
        if (!fonts.length) {
          finish();
          return;
        }
        const draw = signature(frame);
        node.width = frame.w;
        node.height = frame.h;
        node.parentElement!.style.background = "transparent";
        start.current ||= performance.now();
        function run(now: number) {
          const t = Math.max(0, now - start.current);
          if (t >= 3580) {
            finish();
            return;
          }
          const source = plate.current;
          draw(ctx!, t, source?.style.visibility === "visible" && source.width === node.width && source.height === node.height
            ? source : undefined);
          shell.style.setProperty("--visibility", String(smooth((t - 2940) / 610)));
          id = requestAnimationFrame(run);
        }
        run(performance.now());
      })
      .catch(() => {
        if (!stopped) finish();
      });
    return () => {
      stopped = true;
      cancelAnimationFrame(id);
    };
  }, [frame, plate, finish]);
  return (
    <button className="signature" aria-label="Skip opening" onClick={finish}>
      <canvas ref={canvas} />
    </button>
  );
}
