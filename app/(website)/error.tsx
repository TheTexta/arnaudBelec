"use client";

import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";

export default function PublicError({ reset }: { reset: () => void }) {
  return <PublicSiteFrame>
    <main className="site-project-index"><h1>This page didn&apos;t load</h1><button className="site-retry" onClick={reset}>Try again</button></main>
  </PublicSiteFrame>;
}
