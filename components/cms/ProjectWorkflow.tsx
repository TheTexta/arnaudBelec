"use client";

import { useFormFields, useRowLabel } from "@payloadcms/ui";
import { Notice } from "@/lib/shared-cms/react";
import { effectiveVideoSource } from "@/lib/media/youtube";

export function VideoWorkflow() {
  const source = useFormFields(([fields]) => effectiveVideoSource(fields.videoSource?.value, Boolean(fields.film?.value)));
  return <section className="cms-editor-guidance" aria-label="Video source guidance">
    <Notice>{source === "upload" ? "Uploaded film: select a verified video in Media. A separate image cover represents the project in lists."
      : source === "youtube" ? "YouTube: paste a video URL or ID. Nothing is downloaded or imported. Your retained upload is not the primary player."
        : "No primary player: publish text and images without an uploaded film or YouTube player."}</Notice>
    <p>Switching source does not delete an original. Save and preview before publishing. Media visibility follows current published references, not this unsaved form.</p>
  </section>;
}

export function VideoOrderLabel() {
  const { rowNumber } = useRowLabel();
  return <span>Position {(rowNumber ?? 0) + 1}</span>;
}
