"use client";

import { useFormFields, useRowLabel } from "@payloadcms/ui";
import { Notice } from "@/lib/shared-cms/react";
import { effectiveVideoSource } from "@/lib/media/youtube";

export function VideoWorkflow() {
  const source = useFormFields(([fields]) => effectiveVideoSource(fields.videoSource?.value, Boolean(fields.film?.value)));
  return <section className="cms-editor-guidance" aria-label="Video source guidance">
    <Notice>{source === "upload" ? "Choose a verified film from Media."
      : source === "youtube" ? "YouTube: paste a video URL or ID. The video stays on YouTube."
        : "No primary player: only text and images will appear."}</Notice>
  </section>;
}

export function VideoOrderLabel() {
  const { rowNumber } = useRowLabel();
  return <span>Position {(rowNumber ?? 0) + 1}</span>;
}
