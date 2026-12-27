"use client";
import { useEffect, useRef } from "react";
import { clamp, smooth } from "@/lib/gallery/layout";

export function Arrow({ direction, onClick }: { direction: -1 | 1; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = ref.current!,
      path = button.querySelector("path")!;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let x = -1000,
      y = -1000,
      u = 0,
      v = 0,
      id = 0;
    function draw() {
      id = 0;
      const rect = button.getBoundingClientRect(),
        width = rect.width;
      if (!width) return;
      const dx = (x - (direction === 1 ? rect.left + 26 : rect.right - 26)) * direction,
        dy = y - rect.top - rect.height / 2;
      const aim = media.matches
        ? 0
        : button.matches(":focus-visible")
          ? 1
          : smooth(1 - Math.hypot(dx < 0 ? dx * 2.15 : Math.max(0, dx - 56), dy) / 141);
      const lift = button.matches(":focus-visible") ? 0 : clamp(dy * 0.44, -11, 11) * aim;
      u += (aim - u) * 0.25;
      v += (lift - v) * 0.25;
      const length = 19 + (width - 32) * u,
        tip = 8 + length,
        a = 4.65 + u * 2.1;
      path.parentElement!.setAttribute("viewBox", `0 0 ${width} 44`);
      path.setAttribute(
        "d",
        `M8 22 Q${8 + length * 0.69} ${22 + v * 0.1} ${tip} ${22 + v} m${-a} ${-a - v * 0.09} L${tip} ${22 + v} l${-a} ${a - v * 0.09}`,
      );
      if (Math.abs(aim - u) + Math.abs(lift - v) > 0.002) wake();
    }
    function wake() {
      if (!id) id = requestAnimationFrame(draw);
    }
    function move(e: PointerEvent) {
      if (e.pointerType === "mouse" && !media.matches) {
        x = e.clientX;
        y = e.clientY;
        wake();
      }
    }
    function reset() {
      x = y = -1000;
      wake();
    }
    draw();
    const observer = new ResizeObserver(wake);
    observer.observe(button);
    window.addEventListener("pointermove", move);
    document.addEventListener("pointerleave", reset);
    window.addEventListener("resize", wake);
    button.addEventListener("focus", wake);
    button.addEventListener("blur", reset);
    return () => {
      cancelAnimationFrame(id);
      observer.disconnect();
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", reset);
      window.removeEventListener("resize", wake);
      button.removeEventListener("focus", wake);
      button.removeEventListener("blur", reset);
    };
  }, [direction]);
  return (
    <button
      ref={ref}
      onClick={onClick}
      aria-label={direction === 1 ? "Next photograph" : "Previous photograph"}
      className="row-arrow"
    >
      <svg aria-hidden viewBox="0 0 94 44" style={{ transform: `scaleX(${direction})` }}>
        <path d="M8 22H27m-5-5 5 5-5 5" />
      </svg>
    </button>
  );
}
