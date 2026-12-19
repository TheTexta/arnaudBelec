"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import type { PublishedPost, PostSummary } from "@/lib/blog/public";
import { journalDate, journalSpreads, utcDay } from "@/lib/blog/presentation";
import { useDevelop } from "@/components/site/useDevelop";
import BlogContent from "./content";
import "./journal.css";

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
  const { images, body } = journalSpreads(post.body, preview);
  const [position, setPosition] = useState(0);
  const art = useDevelop<HTMLDivElement>(position, "figure");
  const current = images[Math.min(position, Math.max(0, images.length - 1))];
  const date = post.firstPublishedAt || post.updatedAt;
  const remainingArtwork = {
    ...post.body,
    root: {
      ...post.body.root,
      children: images.slice(1).map((image) => ({ type: "upload", version: 1, relationTo: "media", value: image })),
    },
  };
  return (
    <main className={`ab-journal ab-journal-detail${images.length ? "" : " ab-journal-no-art"}`}>
      <div className="ab-journal-spread">
        {current ? (
          <div ref={art} className="ab-journal-art">
            <figure>
              <a
                href={current.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open artwork ${position + 1} at full size`}
              >
                {/* Access-controlled media deliberately bypasses the public optimizer. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={current.url}
                  alt={current.alt || ""}
                  width={current.width ?? undefined}
                  height={current.height ?? undefined}
                  decoding="async"
                />
              </a>
              {current.caption ? <figcaption>{current.caption}</figcaption> : null}
            </figure>
          </div>
        ) : null}
        <article className="ab-journal-paper">
          {preview ? (
            <p className="ab-journal-private" role="status">
              Private preview. Unpublished changes are not visible on the public site.
            </p>
          ) : (
            <Link className="ab-journal-all" href={listPage > 1 ? `/blog?page=${listPage}` : "/blog"} transitionTypes={["folio-back"]}>
              ← &nbsp; All entries
            </Link>
          )}
          <div className="ab-journal-narrative">
            <header>
              <p className="ab-journal-marker">
                <time dateTime={utcDay(date) || undefined}>{journalDate(date)}</time>
              </p>
              <h1>{post.title}</h1>
              {post.excerpt ? <p className="ab-journal-deck">{post.excerpt}</p> : null}
            </header>
            <BlogContent body={body} preview={preview} />
            {images.length > 1 ? (
              <noscript>
                <BlogContent body={remainingArtwork} preview={preview} />
              </noscript>
            ) : null}
            {newsletter ? <div className="ab-journal-newsletter">{newsletter}</div> : null}
          </div>
          {!preview && next ? (
            <Link className="ab-journal-next" href={`/blog/${next.slug}${listPage > 1 ? `?page=${listPage}` : ""}`}>
              Next &nbsp; / &nbsp; {next.title} &nbsp; →
            </Link>
          ) : null}
        </article>
      </div>
      <footer className="ab-journal-band">
        <span>Journal</span>
        {images.length > 1 ? (
          <nav className="ab-journal-turn" aria-label="Artwork spreads">
            <button
              type="button"
              onClick={() => setPosition((index) => Math.max(0, index - 1))}
              disabled={position === 0}
              aria-label="Previous artwork"
            >
              ←
            </button>
            <output aria-live="polite" aria-atomic="true">
              {position + 1} / {images.length}
            </output>
            <button
              type="button"
              onClick={() => setPosition((index) => Math.min(images.length - 1, index + 1))}
              disabled={position >= images.length - 1}
              aria-label="Next artwork"
            >
              →
            </button>
          </nav>
        ) : null}
      </footer>
    </main>
  );
}
