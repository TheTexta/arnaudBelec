"use client";

import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";

export default function PublicError({ reset }: { reset: () => void }) {
  return <PublicSiteFrame>
    <main className="site-project-index"><h1>Page unavailable</h1><p>This page could not be loaded. Please try again.</p><button className="site-retry" onClick={reset}>Try again</button></main>
  </PublicSiteFrame>;
}
