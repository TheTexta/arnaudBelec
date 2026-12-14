"use client";

import { useEffect } from "react";

// A modal dialog and a fullscreen player live above every normal z-index.
// Move the same dot into that layer instead of painting a second cursor.
export function PortfolioCursor() {
  useEffect(() => {
    const dot = document.createElement("div");
    dot.className = "folio-cursor";
    dot.setAttribute("aria-hidden", "true");
    const root = document.documentElement;
    const fine = matchMedia("(any-pointer: fine)");
    const hide = () => {
      root.removeAttribute("data-folio-cursor");
      dot.remove();
    };
    const place = () => {
      const layer = document.fullscreenElement ?? document.querySelector(".folio-index[open]") ?? document.body;
      if (layer !== dot.parentElement) layer.append(dot);
    };
    function move(e: PointerEvent) {
      if (!fine.matches || e.pointerType === "touch" || e.target instanceof HTMLIFrameElement) {
        hide();
        return;
      }
      if (!dot.isConnected) {
        place();
        root.setAttribute("data-folio-cursor", "");
      }
      dot.style.transform = `translate3d(${e.clientX}px,${e.clientY}px,0)`;
    }
    function layerChanged() {
      if (root.hasAttribute("data-folio-cursor")) place();
    }
    function leave(e: PointerEvent) {
      if (!e.relatedTarget) hide();
    }
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerdown", move, true);
    document.addEventListener("pointerout", leave);
    document.addEventListener("toggle", layerChanged, true);
    document.addEventListener("fullscreenchange", layerChanged);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerdown", move, true);
      document.removeEventListener("pointerout", leave);
      document.removeEventListener("toggle", layerChanged, true);
      document.removeEventListener("fullscreenchange", layerChanged);
      window.removeEventListener("blur", hide);
    };
  }, []);
  return null;
}
