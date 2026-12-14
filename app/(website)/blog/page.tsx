import type { Metadata } from "next";
import { publishedJournalPosts } from "@/lib/blog/public";
import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";
import { JournalIndex } from "@/app/blog/JournalIndex";

export const metadata: Metadata = { title: "Journal — Arnaud Belec", description: "Notes, photographs, films, and music by Arnaud Belec." };
export const dynamic = "force-dynamic";

export default async function BlogPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const query = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(query.page ?? "1", 10) || 1));
  const { posts, more } = await publishedJournalPosts(page);
  return <PublicSiteFrame><JournalIndex posts={posts} page={page} more={more} /></PublicSiteFrame>;
}
