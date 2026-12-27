"use client";

import { useEffect } from "react";

const samplers = new WeakMap<Element, (x: number, y: number) => string | undefined>();

export function registerCursorSample(canvas: HTMLCanvasElement, sample: (x: number, y: number) => string | undefined) {
  const portfolio = canvas.closest(".portfolio");
  if (!portfolio) return;
  samplers.set(portfolio, sample);
  return () => samplers.delete(portfolio);
}

// A modal dialog and a fullscreen player live above every normal z-index.
// Move the same cursor into that layer so it keeps its current shape.
export function PortfolioCursor() {
  useEffect(() => {
    const dot = document.createElement("div");
    dot.className = "folio-cursor";
    dot.setAttribute("aria-hidden", "true");
    const root = document.documentElement;
    const fine = matchMedia("(any-pointer: fine)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let reopen: number | undefined;
    let hovered: Element | null = null;
    let x = 0, y = 0;
    const release = () => {
      clearTimeout(reopen);
      delete dot.dataset.picked;
    };
    const layerObserver = new MutationObserver(place);
    const hide = () => {
      layerObserver.disconnect();
      hovered = null;
      release();
      root.removeAttribute("data-folio-cursor");
      dot.remove();
    };
    function place() {
      const layer = document.fullscreenElement ?? document.querySelector(".folio-index:is([open],[data-dismissing])") ?? document.body;
      if (layer === dot.parentElement) return;
      layerObserver.disconnect();
      layer.append(dot);
      if (layer instanceof HTMLDialogElement) {
        layerObserver.observe(layer, { attributes: true, attributeFilter: ["open", "data-dismissing"] });
      }
    }
    function updateShape() {
      if (!hovered) return;
      const sample = hovered.getAttribute("data-sample");
      const clickable = hovered.closest("a[href],button:enabled,input:enabled,select:enabled,summary,[role=button],.film-player video,[data-neighbour]");
      const mode = clickable ? "link" : sample ? "sample" : "idle";
      if (dot.dataset.mode !== mode) {
        release();
        dot.dataset.mode = mode;
      }
      if (dot.hasAttribute("data-picked")) return;
      const portfolio = hovered.closest(".portfolio");
      const colour = sample || (portfolio && samplers.get(portfolio)?.(x, y));
      if (colour) dot.style.setProperty("--sample", colour);
      else if (!dot.style.getPropertyValue("--sample") && portfolio) {
        dot.style.setProperty("--sample", getComputedStyle(portfolio).getPropertyValue("--folio-glow"));
      }
    }
    function move(e: PointerEvent) {
      const target = e.target;
      if (!fine.matches || e.pointerType === "touch" || !(target instanceof Element) || target instanceof HTMLIFrameElement) {
        hide();
        return;
      }
      if (!dot.isConnected) {
        if (e.type === "pointerover") return;
        place();
        root.setAttribute("data-folio-cursor", "");
        if (!reduced.matches) dot.animate({ opacity: [0, 1] }, { duration: 160, easing: "ease-out" });
      }
      x = e.clientX;
      y = e.clientY;
      dot.style.transform = `translate3d(${x}px,${y}px,0)`;
      hovered = target;
      updateShape();
      if (dot.dataset.mode === "sample" && e.type === "pointerdown" && e.button === 0) {
        clearTimeout(reopen);
        dot.dataset.picked = "";
      }
    }
    function up() {
      // A quick click still gets a complete, legible closed ring.
      if (dot.hasAttribute("data-picked")) reopen = window.setTimeout(() => {
        release();
        updateShape();
      }, 230);
    }
    function layerChanged() {
      if (root.hasAttribute("data-folio-cursor")) place();
    }
    function leave(e: PointerEvent) {
      if (!e.relatedTarget) hide();
    }
    // Gallery sampling runs on the target before these bubbling events.
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerover", move);
    document.addEventListener("pointerdown", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", release);
    document.addEventListener("folio-sample", updateShape);
    document.addEventListener("pointerout", leave);
    document.addEventListener("toggle", layerChanged, true);
    document.addEventListener("fullscreenchange", layerChanged);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerover", move);
      document.removeEventListener("pointerdown", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", release);
      document.removeEventListener("folio-sample", updateShape);
      document.removeEventListener("pointerout", leave);
      document.removeEventListener("toggle", layerChanged, true);
      document.removeEventListener("fullscreenchange", layerChanged);
      window.removeEventListener("blur", hide);
    };
  }, []);
  return null;
}
