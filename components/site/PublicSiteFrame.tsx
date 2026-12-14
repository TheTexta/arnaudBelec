import { ViewTransition, type ReactNode } from "react";
import { getPublicSiteSettings } from "@/lib/site/public";
import type { PagePalette } from "@/lib/site/page-palette";
import { HOME_SECTIONS, homePreview } from "@/lib/site/homepage";
import { loadPublicPhotographs, type PublicPhotograph } from "@/lib/supabase-public";
import { SiteShell } from "./SiteShell";

// A route owns its server-rendered palette; a cached ancestor layout cannot know
// a descendant slug. Only the audio provider stays in the persistent root.
export async function PublicSiteFrame({
  children,
  palette = null,
  photographs,
}: {
  children: ReactNode;
  palette?: PagePalette | null;
  photographs?: PublicPhotograph[];
}) {
  const settings = await getPublicSiteSettings();
  const photos =
    photographs ??
    (HOME_SECTIONS.some(({ key }) => settings.homepage[key].source === "photograph")
      ? await loadPublicPhotographs()
      : []);
  const previews = Object.fromEntries(
    HOME_SECTIONS.map(({ key, href }) => [href, homePreview(settings.homepage[key], photos)?.src]),
  );
  return (
    <ViewTransition default="none" enter="folio-arrive" exit="folio-depart">
      <SiteShell previews={previews} palette={palette}>
        {children}
      </SiteShell>
    </ViewTransition>
  );
}
