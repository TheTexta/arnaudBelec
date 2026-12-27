"use client";

import { useCallback, useMemo, useState } from "react";
import AdminPanel from "@/app/admin/admin-panel";
import { SiteAdminProvider } from "@/app/admin/admin-access";
import { PhotographGallery, usePublishedPhotographs } from "./PhotographGallery";
import { cmsRequest } from "./request";

function PhotographsWithCatalogue() {
  const catalogue = usePublishedPhotographs(true);
  return <>
    <AdminPanel onPublished={catalogue.refresh} />
    <section className="cms-studio-section">
      <h2>Published photographs</h2>
      <PhotographGallery catalogue={catalogue} />
    </section>
  </>;
}

export function PhotographsClient({ userId, email, expansion }: { userId: string; email: string; expansion: boolean }) {
  const [warning, setNavigationWarning] = useState<string | null>(null);
  const confirmNavigation = useCallback((event: React.MouseEvent<HTMLAnchorElement>) => { if (warning && !window.confirm(warning)) event.preventDefault(); }, [warning]);
  const access = useMemo(() => ({ userId, email, request: cmsRequest, setNavigationWarning, confirmNavigation }), [userId, email, confirmNavigation]);
  return <SiteAdminProvider value={access}>
    <div className="blog-admin cms-photographs">{expansion ? <PhotographsWithCatalogue /> : <AdminPanel />}</div>
  </SiteAdminProvider>;
}
