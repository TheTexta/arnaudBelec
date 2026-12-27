import type { Metadata } from "next";
import { cache } from "react";
import { printMetadata } from "@/lib/gallery/model";
import { HomeEntrance } from "@/components/site/HomeEntrance";
import { getPublicSiteSettings } from "@/lib/site/public";
import { loadPublicPhotographs } from "@/lib/supabase-public";
import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const catalogue = cache(loadPublicPhotographs);
const galleryMetadata: Metadata = {
  title: "Arnaud Belec",
  description: "Photographs, films, fashion and writing by Arnaud Belec.",
  alternates: { canonical: "/" },
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { photo } = await searchParams;
  if (typeof photo !== "string") return galleryMetadata;
  const print = (await catalogue()).find((item) => item.id === photo);
  if (!print) return galleryMetadata;
  const { title, description, canonical } = printMetadata(print);
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title, description, type: "article",
      images: [{ url: print.src, width: print.width, height: print.height, alt: description }],
    },
  };
}

export default async function Page({ searchParams }: Props) {
  const [photographs, settings, query] = await Promise.all([
    catalogue(),
    getPublicSiteSettings(),
    searchParams,
  ]);
  return (
    <PublicSiteFrame>
      <HomeEntrance photographs={photographs} settings={settings} query={query} />
    </PublicSiteFrame>
  );
}
