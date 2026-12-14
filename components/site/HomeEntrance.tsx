import type { SiteSettings } from "@/lib/site/types";
import type { PublicPhotograph } from "@/lib/supabase-public";
import { edits, first, select } from "@/lib/gallery/model";
import { SiteNavigation } from "./SiteNavigation";
import { Gallery } from "./gallery/Gallery";

export function HomeEntrance({
  photographs,
  settings,
  query = {},
}: {
  photographs: PublicPhotograph[];
  settings: SiteSettings;
  query?: Record<string, string | string[] | undefined>;
}) {
  const groups = { colourPhotoIds: settings.colourPhotoIds, monochromePhotoIds: settings.monochromePhotoIds };
  const sets = edits(photographs, groups),
    opening = first(sets, settings);
  if (!opening)
    return (
      <main className="empty-gallery">
        <h1>Index</h1>
        <SiteNavigation />
        <p>{settings.intro}</p>
        <p>No photographs available yet.</p>
      </main>
    );
  const selected = photographs.find((p) => p.id === query.photo);
  return (
    <Gallery
      key={selected?.id + ":" + query.mode}
      photographs={photographs}
      groups={groups}
      opening={opening}
      requested={
        selected ? select(sets, selected.id, typeof query.mode === "string" ? query.mode : undefined) : undefined
      }
      variant={query.variant === "A" ? "A" : "B"}
    />
  );
}
