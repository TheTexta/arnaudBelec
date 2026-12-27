"use client";

import { useState } from "react";

export const mediaSource = (id: string) => `/blog/media/${encodeURIComponent(id)}`;

export function PreviewImage({ src, alt, width, height, loading = "lazy" }: {
  src: string; alt: string; width?: number | null; height?: number | null; loading?: "lazy" | "eager";
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return <span className="cms-gallery-error">Preview unavailable</span>;
  // eslint-disable-next-line @next/next/no-img-element -- Private files need the browser session. Public thumbnails already use the resize endpoint.
  return <img src={src} alt={alt} width={width ?? undefined} height={height ?? undefined} loading={loading} onError={() => setFailed(src)} />;
}
