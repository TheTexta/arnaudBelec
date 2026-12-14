"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Frame } from "@/lib/gallery/layout";

type Preview = { src: string; pane: Frame["mid"][number]; unit: number };
export type PreviewHandle = { show: (preview?: Preview) => void };

export function LightPreview({ ref }: { ref: Ref<PreviewHandle> }) {
  const reduced = useReducedMotion();
  const [visible, setVisible] = useState<Preview>();
  const requested = useRef<Preview>(undefined);
  const timer = useRef<number>(undefined);

  useImperativeHandle(ref, () => ({
    show(next) {
      if (next?.src === requested.current?.src && next?.pane === requested.current?.pane) return;
      requested.current = next;
      clearTimeout(timer.current);
      if (!next || reduced) {
        setVisible(undefined);
        return;
      }
      // Hold the last developed exposure until its replacement has decoded.
      timer.current = window.setTimeout(async () => {
        const image = new Image();
        image.src = next.src;
        try {
          await image.decode();
          if (requested.current === next) setVisible(next);
        } catch {
          if (requested.current === next) setVisible(undefined);
        }
      }, 145);
    },
  }), [reduced]);
  useEffect(() => () => {
    clearTimeout(timer.current);
    requested.current = undefined;
  }, []);

  return (
    <AnimatePresence>
      {visible && !reduced && (
        <motion.div className="light-preview" aria-hidden key={`${visible.src}:${visible.pane.i}`}
          initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: "easeInOut" }}
          style={{
            left: visible.pane.x / visible.unit, top: visible.pane.y / visible.unit,
            width: visible.pane.width / visible.unit, height: visible.pane.height / visible.unit,
          }}>
          <div style={{ backgroundImage: `url(${JSON.stringify(visible.src)})` }} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
