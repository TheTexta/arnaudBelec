import type { ReactNode } from "react";
import { paletteStyle } from "@/lib/site/palette-style";
import type { PagePalette } from "@/lib/site/page-palette";

// The route owns its palette; the scene and its controls live in the layout.
export function PublicSiteFrame({ children, palette = null }: { children: ReactNode; palette?: PagePalette | null }) {
  return <div className="folio-pane" style={paletteStyle(palette)}>{children}</div>;
}
