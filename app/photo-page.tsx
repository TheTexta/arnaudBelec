"use client";
import { useState, type CSSProperties } from "react";
import Link from "next/link";
import type { PublicPhotograph as Photo } from "@/lib/supabase-public";
import type { PhotoGroups, PhotoMode } from "@/lib/photographs/presentation";
import { edits, galleryLink, imageURL, title } from "@/lib/gallery/model";
import { useGallerySession } from "@/components/site/GallerySession";
import { useDevelop } from "@/components/site/useDevelop";

export default function PhotoPage({ photographs, photoGroups }: { photographs: Photo[]; photoGroups?: PhotoGroups }) {
  const sets = edits(photographs, photoGroups);
  const { position } = useGallerySession();
  const [mode, setMode] = useState<PhotoMode>("all");
  const archive = useDevelop<HTMLElement>(mode, "section", "type");
  const labels = { all: "All frames", colour: "Colour", monochrome: "B&W" };
  const series = new Map<string, Photo[]>();
  for (const p of sets[mode]) {
    const name = p.title?.trim() || "Photographs";
    const group = series.get(name) ?? [];
    group.push(p);
    series.set(name, group);
  }
  return (
    <main className="photo-archive" ref={archive}>
      <h1>All frames</h1>
      {!photographs.length ? (
        <p>No photographs available yet.</p>
      ) : (
        <>
          <nav aria-label="Photography collections">
            {(["all", "colour", "monochrome"] as const).map((k) =>
              sets[k].length ? (
                <button key={k} aria-pressed={k === mode} onClick={() => setMode(k)}>
                  {labels[k]}
                </button>
              ) : null,
            )}
          </nav>
          <p>Pick a colour in the gallery to follow it to another photograph. Select the title to enlarge.</p>
          {[...series].map(([name, photos]) => (
            <section key={name}>
              <h2>{name}</h2>
              <div
                style={
                  {
                    "--row-height": `${Math.min(11.5, (94 - photos.length) / photos.reduce((sum, item) => sum + item.width / item.height, 0))}vw`,
                  } as CSSProperties
                }
              >
                {photos.map((p) => (
                  <Link
                    key={p.id}
                    prefetch={false}
                    href={galleryLink({ id: p.id, mode }, position.variant)}
                    aria-current={position.current?.id === p.id ? "true" : undefined}
                    aria-label={`View ${title(p)} — ${p.filename}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imageURL(p, 640)}
                      loading="lazy"
                      width={p.width}
                      height={p.height}
                      alt={p.altText || title(p)}
                      style={{ background: p.backgroundHex ?? undefined }}
                    />
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </main>
  );
}
