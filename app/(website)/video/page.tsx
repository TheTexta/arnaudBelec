import type { Metadata } from "next";
import { ProjectFeed } from "@/components/site/ProjectFeed";
import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";
import { getPublicSiteSettings } from "@/lib/site/public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Films — Arnaud Belec",
  description: "Films and moving-image projects by Arnaud Belec.",
  alternates: { canonical: "/video" },
};

export default async function Page({ searchParams }: { searchParams: Promise<{ film?: string | string[] }> }) {
  const [settings, { film }] = await Promise.all([getPublicSiteSettings(), searchParams]);
  const initialSlug = Array.isArray(film) ? film[0] : film;
  return <PublicSiteFrame><ProjectFeed kind="video" initialSlug={initialSlug} videoPage={settings.videoPage} /></PublicSiteFrame>;
}
