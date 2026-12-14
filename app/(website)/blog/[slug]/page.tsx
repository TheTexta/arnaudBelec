import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publishedPost, nextPublishedPost } from "@/lib/blog/public";
import { JournalEntry } from "@/app/blog/JournalEntry";
import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";
import { pagePalette } from "@/lib/site/page-palette";
import { newsletterConfigured } from "@/lib/newsletter/config";
import { SubscribeForm } from "@/components/site-newsletter/SubscribeForm";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await publishedPost((await params).slug);
  if (!post) return { title: "Post not found — Arnaud Belec", robots: { index: false } };
  return { title: `${post.title} — Arnaud Belec`, description: post.excerpt || undefined, openGraph: { type: "article", title: post.title, description: post.excerpt || undefined, publishedTime: post.firstPublishedAt ?? undefined, modifiedTime: post.updatedAt } };
}

export default async function PostPage({ params, searchParams }: Props) {
  const post = await publishedPost((await params).slug);
  if (!post) notFound();
  const [next, newsletterAvailable, query] = await Promise.all([nextPublishedPost(post.id), newsletterConfigured(), searchParams]);
  const listPage = Math.max(1, Math.min(10_000, Number.parseInt(query.page ?? "1", 10) || 1));
  return <PublicSiteFrame palette={pagePalette(post.palette)}><JournalEntry post={post} next={next} listPage={listPage} newsletter={newsletterAvailable ? <SubscribeForm /> : null} /></PublicSiteFrame>;
}
