"use client";

import { useState } from "react";
import Link from "next/link";
import { EditorialPage } from "@/components/site/EditorialPage";
import type { JournalSummary } from "@/lib/blog/public";
import { journalDate, utcDay } from "@/lib/blog/presentation";

const pickAxis = () => Math.floor(Math.random() * 4);

function Cover({ entry }: { entry: JournalSummary }) {
  if (!entry.cover) return <span className="ab-journal-type-cover">{entry.title}</span>;
  return (
    // Published images use the CMS gateway directly.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={entry.cover.url}
      alt={entry.cover.alt || entry.title}
      width={entry.cover.width ?? undefined}
      height={entry.cover.height ?? undefined}
      decoding="async"
    />
  );
}

export function JournalIndex({ posts, page, more }: { posts: JournalSummary[]; page: number; more: boolean }) {
  const [selection, setSelection] = useState({ id: posts[0]?.id, previous: "", axis: 0 });
  const active = posts.find((post) => post.id === selection.id) ?? posts[0];
  const previous = posts.find((post) => post.id === selection.previous);
  const entryHref = (slug: string) => `/blog/${slug}${page > 1 ? `?page=${page}` : ""}`;
  function select(id: string) {
    if (active && active.id !== id) setSelection({ id, previous: active.id, axis: pickAxis() });
  }

  const groups = new Map<string, JournalSummary[]>();
  for (const post of posts) {
    const day = utcDay(post.firstPublishedAt || post.updatedAt);
    const group = groups.get(day) ?? [];
    group.push(post);
    groups.set(day, group);
  }

  return (
    <EditorialPage section="journal" image={active?.cover ?? undefined} className="ab-journal-index">
      <div className="editorial-spread">
        {active && (
          <Link
            data-tile="artwork"
            data-shared={active.cover?.url}
            className="ab-journal-art ab-journal-cover"
            href={entryHref(active.slug)}
            aria-label={`Read ${active.title}`}
          >
            <div key={active.id} className="ab-journal-prints" data-axis={selection.axis}>
              {previous && <span className="ab-journal-outgoing" aria-hidden="true"><Cover entry={previous} /></span>}
              <span className="ab-journal-incoming"><Cover entry={active} /></span>
            </div>
          </Link>
        )}
        <section className="editorial-paper" data-tile="entries" aria-labelledby="journal-heading">
          <div className="ab-journal-list">
            <h1 id="journal-heading" className="sr-only">Journal</h1>
            {Array.from(groups, ([day, entries]) => (
              <section className="ab-journal-date-group" key={day || "undated"} aria-label={journalDate(day)}>
                <h2 className="ab-journal-marker">
                  <time dateTime={day || undefined}>{journalDate(day)}</time>
                </h2>
                {entries.map((post) => (
                  <Link
                    className="ab-journal-row"
                    key={post.id}
                    href={entryHref(post.slug)}
                    onPointerEnter={(event) => { if (event.pointerType !== "touch") select(post.id); }}
                    onFocus={() => select(post.id)}
                    aria-current={post.id === active?.id ? "true" : undefined}
                  >
                    {post.title}
                  </Link>
                ))}
              </section>
            ))}
            {!posts.length && (
              <p className="ab-journal-empty">
                {page === 1 ? "The journal is quiet for now. Come back soon." : "No more posts on this page."}
              </p>
            )}
            {(page > 1 || more) && (
              <nav className="ab-journal-pagination" aria-label="Journal pages">
                {page > 1 && <Link href={page === 2 ? "/blog" : `/blog?page=${page - 1}`} transitionTypes={["folio-back"]}>← Newer posts</Link>}
                {more && <Link href={`/blog?page=${page + 1}`}>Older posts →</Link>}
              </nav>
            )}
          </div>
        </section>
      </div>
    </EditorialPage>
  );
}
