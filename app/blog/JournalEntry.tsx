"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { OriginalVideo } from "@/components/media/OriginalVideo";
import { EditorialPage } from "@/components/site/EditorialPage";
import type { PublishedPost, PostSummary } from "@/lib/blog/public";
import type { PublicMedia } from "@/lib/site/types";
import { journalDate, utcDay } from "@/lib/blog/presentation";
import { journalMedia } from "./journal-media";
import { JournalAudio } from "./JournalAudio";
import BlogContent from "./content";
import "@/components/site/editorial.css";
import "./journal.css";

function ArtworkLink({ image, number, watch }: { image: PublicMedia; number: number; watch?: string }) {
  return (
    <a
      href={watch || image.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={watch ? "Watch on YouTube" : `Open artwork ${number} at full size`}
    >
      {/* Published and authenticated preview media bypass the public optimizer. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.url} alt={image.alt || ""} width={image.width ?? undefined}
        height={image.height ?? undefined} decoding="async" loading={number === 1 ? "eager" : "lazy"} />
      {watch && <span className="ab-journal-watch">Watch on YouTube</span>}
    </a>
  );
}

export function JournalEntry({
  post,
  next = null,
  preview = false,
  newsletter,
  listPage = 1,
}: {
  post: PublishedPost;
  next?: PostSummary | null;
  preview?: boolean;
  newsletter?: ReactNode;
  listPage?: number;
}) {
  const { images, media, body, channel } = journalMedia(post.body, post.title, preview);
  const [{ position, previous, axis }, setPosition] = useState({ position: 0, previous: -1, axis: 0 });
  const cover = useRef<HTMLDivElement>(null);
  const current = images[position] || images[0];
  const date = post.firstPublishedAt || post.updatedAt;
  const query = listPage > 1 ? `?page=${listPage}` : "";
  const extra = images.slice(1);
  const hasMedia = extra.length > 0 || media.length > 0;
  const hasAudio = media.some(({ kind }) => kind === "audio");
  const hasVideo = media.some(({ kind }) => kind === "video") || (extra.length > 0 && channel);
  const action = hasVideo && hasAudio ? "Watch and listen" : hasVideo ? "Watch" : hasAudio ? "Listen" : "More images";
  function changeArtwork(index: number) {
    setPosition({ position: index, previous: position, axis: Math.floor(Math.random() * 4) });
    cover.current?.scrollIntoView({ block: "center" });
  }

  return (
    <EditorialPage section="journal" image={current} className="ab-journal-detail" footer={
      <>
        {images.length > 1 && (
          <nav className="ab-journal-turn" aria-label="Artwork spreads">
            <button type="button" onClick={() => changeArtwork(position - 1)} disabled={position === 0} aria-label="Previous artwork">←</button>
            <output aria-live="polite" aria-atomic="true">{position + 1} / {images.length}</output>
            <button type="button" onClick={() => changeArtwork(position + 1)} disabled={position >= images.length - 1} aria-label="Next artwork">→</button>
          </nav>
        )}
        {!preview && next && <Link className="ab-journal-next" href={`/blog/${next.slug}${query}`} aria-label={`Next entry, ${next.title}`}>Next entry&nbsp; →</Link>}
      </>
    }>
      <div className="editorial-spread">
        {current && (
          <figure className="ab-journal-figure">
            <div className="ab-journal-art" data-tile="artwork" data-shared={current.url} ref={cover}>
              <div key={current.id + position} className="ab-journal-prints" data-axis={axis}>
                {images[previous] && (
                  <div className="ab-journal-outgoing" inert>
                    <ArtworkLink image={images[previous]} number={previous + 1} />
                  </div>
                )}
                <div className="ab-journal-incoming"><ArtworkLink image={current} number={position + 1} /></div>
              </div>
            </div>
            {current.caption && <figcaption>{current.caption}</figcaption>}
          </figure>
        )}
        <article className="editorial-paper" data-tile="article">
          <div className="ab-journal-narrative">
            {preview ? (
              <p className="ab-journal-private" role="status">Private preview. Unpublished changes are not visible on the public site.</p>
            ) : (
              <Link className="ab-journal-all" href={`/blog${query}`} transitionTypes={["folio-back"]}>← &nbsp; All entries</Link>
            )}
            <header>
              <p className="ab-journal-marker">
                <time dateTime={utcDay(date) || undefined}>{journalDate(date)}</time>
              </p>
              <h1>{post.title}</h1>
              {post.excerpt && <p className="ab-journal-deck">{post.excerpt}</p>}
            </header>
            <BlogContent body={body} preview={preview} />
            {hasMedia && <a className="ab-journal-more" href="#entry-media">{action} &nbsp; ↓</a>}
          </div>
        </article>
      </div>
      {hasMedia && (
        <section id="entry-media" className="ab-journal-media" aria-label="Entry media" tabIndex={-1}>
          {extra.map((image, i) => (
            <div key={`${image.id}-${i}`} data-tile={`artwork-${i + 2}`}>
              <figure>
                <ArtworkLink image={image} number={i + 2} watch={i === 0 ? channel : undefined} />
                {image.caption && <figcaption>{image.caption}</figcaption>}
              </figure>
            </div>
          ))}
          {media.map(({ kind, url, title, caption }, i) => (
            <div key={`${url}-${i}`} data-tile={`${kind}-${i}`}>
              {kind === "audio" ? <JournalAudio url={url} title={title} /> : (
                <figure>
                  <OriginalVideo src={url} label={title} />
                  {caption && <figcaption>{caption}</figcaption>}
                </figure>
              )}
            </div>
          ))}
        </section>
      )}
      {newsletter}
    </EditorialPage>
  );
}
