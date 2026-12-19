"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { PublicPhotograph as Photo } from "@/lib/supabase-public";
import type { PhotoGroups } from "@/lib/photographs/presentation";
import { edits, detail, title, galleryLink } from "@/lib/gallery/model";
import { useGallerySession } from "@/components/site/GallerySession";

export default function PhotoDetail({
  photograph: p,
  photographs,
  photoGroups,
}: {
  photograph: Photo;
  photographs: Photo[];
  photoGroups?: PhotoGroups;
}) {
  const { position } = useGallerySession(),
    router = useRouter();
  const sets = edits(photographs, photoGroups),
    edit = position.current?.mode ?? "all";
  const mode = sets[edit].some((item) => item.id === p.id) ? edit : "all";
  const rows = sets[mode],
    i = rows.findIndex((item) => item.id === p.id);
  const previous = detail(rows[(i + rows.length - 1) % rows.length]),
    next = detail(rows[(i + 1) % rows.length]);
  useEffect(() => {
    function navigate(e: KeyboardEvent) {
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        document.querySelector("dialog[open],:popover-open") ||
        rows.length < 2
      )
        return;
      if (e.key === "ArrowLeft") router.push(previous, { transitionTypes: ["folio-back"] });
      if (e.key === "ArrowRight") router.push(next);
    }
    window.addEventListener("keydown", navigate);
    return () => window.removeEventListener("keydown", navigate);
  }, [router, previous, next, rows.length]);
  return (
    <main className="full-print">
      <h1 className="full-title">
        <Link href={galleryLink({ id: p.id, mode }, position.variant)} transitionTypes={["folio-back"]}>{title(p)}</Link>
      </h1>
      {/* Original is the full-resolution destination. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={p.src}
        width={p.width}
        height={p.height}
        alt={p.altText || title(p)}
      />
      <nav aria-label="Photographs">
        <Link href="/photos" aria-label="All frames" transitionTypes={["folio-back"]}>
          {i + 1} / {rows.length}
        </Link>
        {rows.length > 1 && (
          <>
            <Link aria-label="Previous photograph" href={previous} transitionTypes={["folio-back"]}>
              ←
            </Link>
            <Link aria-label="Next photograph" href={next}>
              →
            </Link>
          </>
        )}
      </nav>
    </main>
  );
}
