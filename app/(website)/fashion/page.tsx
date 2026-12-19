import type { Metadata } from "next";
import { ProjectFeed } from "@/components/site/ProjectFeed";
import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Fashion — Arnaud Belec",
  description: "Fashion projects and collections by Arnaud Belec.",
  alternates: { canonical: "/fashion" },
};

export default function Page() {
  return <PublicSiteFrame><ProjectFeed kind="fashion" /></PublicSiteFrame>;
}
