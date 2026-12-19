"use client";

import { useState } from "react";
import Link from "next/link";
import type { JournalSummary } from "@/lib/blog/public";
import { journalDate, utcDay } from "@/lib/blog/presentation";
import { useDevelop } from "@/components/site/useDevelop";
import "./journal.css";

export function JournalIndex({ posts, page, more }: { posts: JournalSummary[]; page: number; more: boolean }) {
  const [selected, setSelected] = useState(posts[0]?.id);
  const active = posts.find((post) => post.id === selected) ?? posts[0];
  const art = useDevelop<HTMLDivElement>(active?.id ?? "", "img, p");
  const entryHref = (slug: string) => `/blog/${slug}${page > 1 ? `?page=${page}` : ""}`;
  const groups = new Map<string, JournalSummary[]>();
  for (const post of posts) {
    const day = utcDay(post.firstPublishedAt || post.updatedAt);
    const group = groups.get(day) ?? [];
    group.push(post);
    groups.set(day, group);
  }
  return (
    <main className="ab-journal">
      <div className="ab-journal-spread">
        <div ref={art} className="ab-journal-art ab-journal-cover">
          {active?.cover ? (
            <Link href={entryHref(active.slug)} aria-label={`Read ${active.title}`}>
              {/* Already authorized by the published media gateway. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={active.cover.url}
                alt={active.cover.alt || active.title}
                width={active.cover.width ?? undefined}
                height={active.cover.height ?? undefined}
                decoding="async"
              />
            </Link>
          ) : (
            <p>{active ? active.title : "Journal"}</p>
          )}
        </div>
        <section className="ab-journal-paper" aria-labelledby="journal-heading">
          <h1 id="journal-heading">Journal</h1>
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
                  onPointerEnter={() => setSelected(post.id)}
                  onFocus={() => setSelected(post.id)}
                  aria-current={post.id === active?.id ? "true" : undefined}
                >
                  {post.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={post.cover.url} alt="" width={90} height={90} loading="lazy" decoding="async" />
                  ) : (
                    <span className="ab-journal-text-thumb" aria-hidden="true">
                      Aa
                    </span>
                  )}
                  <span>
                    <span className="ab-journal-entry-title">{post.title}</span>
                    {post.excerpt ? <span className="ab-journal-excerpt">{post.excerpt}</span> : null}
                  </span>
                  <span className="ab-journal-corner" aria-hidden="true">
                    ↗
                  </span>
                </Link>
              ))}
            </section>
          ))}
          {!posts.length ? (
            <p className="ab-journal-empty">
              {page === 1 ? "The journal is quiet for now. Come back soon." : "No more posts on this page."}
            </p>
          ) : null}
          {page > 1 || more ? (
            <nav className="ab-journal-pagination" aria-label="Journal pages">
              {page > 1 ? <Link href={page === 2 ? "/blog" : `/blog?page=${page - 1}`} transitionTypes={["folio-back"]}>← Newer posts</Link> : null}
              {more ? <Link href={`/blog?page=${page + 1}`}>Older posts →</Link> : null}
            </nav>
          ) : null}
        </section>
      </div>
      <footer className="ab-journal-band">
        <span>Journal</span>
      </footer>
    </main>
  );
}
