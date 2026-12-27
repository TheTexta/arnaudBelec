---
version: 1
slug: "fashion-projects"
primary_target: "components/site/ProjectDetail.tsx"
related_targets: ["components/site/site.css", "app/(website)/fashion"]
---

# Fashion project reading layout

On 2026-11-06 the local checkout used P22 and pastels in `components/site/`.
The separate Circle of Fashion release used `components/projects/Projects.tsx`
and `fashion.css` with Jost, Nunito Sans, black and tan. Both versions
borrowed the column width and gutters from Dexter's portfolio writeups.
See [the design guide](../../DESIGN.md) for the current collection layout.

## Direction contract

**THESIS:** Show the photographs in one centred column, in source order.

**OWN-WORLD:** Retain the existing Fashion colours, Regular-only P22 font,
sharp original media, square controls, background texture and visible focus.
Borrow only the portfolio writeup's 672px reading measure and mobile gutters.

**STORY:** Read the project name and exact source introduction, then scroll its
photographs in source order. Return through the existing Fashion index link.
The separate PHASSION series and existing private Fashion selection are excluded.

**FIRST VIEWPORT:** Existing site navigation, a quiet return link, left-aligned
project title/year/introduction, then the first uncropped photograph in the same
centred column. The remaining photographs stack at their natural aspect ratios.

**FORM:** Follow the owner's portfolio writeup reference.
`seed: none (user-pinned)`.

**FINISH:** Review the collection, record the result, update `DESIGN.md` and document the source of each image shipped with the site.

## Boundaries

Use the existing native Media and Fashion project model, protected preview and
published-only loaders. No production import, publication, migration or deployment
is authorized by the local implementation. Extracted Adobe JPEG renditions are
retained byte-for-byte with their source URLs, order and checksums in an ignored
local bundle; they are not camera originals or automatically published assets.
Video, photography and other in-flight source changes remain untouched.

## Local review, 2026-11-06

Only the Fashion layout changed. `DESIGN.md` and `.impeccable/design.json`
kept the existing P22 settings and Fashion colours.

Compared `components/site/ProjectDetail.tsx` and `components/site/site.css`
at lines 130 to 136 with
`portfolio/app/components/projects/project-write-up.tsx`: only the centred reading
measure and responsive gutters are borrowed. Fashion places its introduction
once, above the cover; Video retains its introduction position and desktop
two-column gallery. The Fashion column caps at (672px), with minimum gutters of
(20px), increasing to (32px) at (640px). Images retain natural ratios without
the shared height ceiling. No monochrome portfolio styling, new colours, type
roles, cards, generated compositions or shipping raster assets were introduced.

The review covered four captures in `.local/fashion-browser/`:
`fashion-390-viewport.png`, `fashion-390-full.png`,
`fashion-1440-viewport.png` and `fashion-1440-full.png`. They show the existing
P22 handwriting, dark-blue public ink, pastel/textured Fashion ground and shared
navigation; left-aligned title/year/copy precede an uncropped, ordered vertical
sequence. The full-page captures are sequence evidence, not full-size glyph
inspection; the viewport captures and browser glyph check supply that evidence.

`result.json` records **13 passing browser checks** using actual Next routes,
loopback-only CMS/local files and blocked external requests. At (390px), the
column measures (350px) with (20px) side gutters; at (1440px), it measures (672px)
with (384px) side margins. Checks cover exact copy once, ten images in order,
natural ratios, one column, no overflow, actual P22 glyphs, visible keyboard focus,
Fashion index round-trip, draft/unknown-slug 404s, unchanged Video layout/controls
and a mounted, after-hydration image-failure original-link fallback. The optional
manifest fixture is disposable local public test state; the default fixture stays
synthetic and no CMS publishing bypass is hardcoded into application source.

An independent reviewer reran three parser tests, inspected the other results
and cleared the local code and screenshots. The CSS scan found eight existing
colour and type warnings. The layout added no new values. Import, publication
and deployment still needed approval. The P22 licence and differences between
`main` and the category release remained open. See `docs/circle-of-fashion.md`.

## Production review, 2026-11-06

Live: <https://arnaud-belec.vercel.app/fashion/circle-of-fashion>, deployment
`dpl_9ncY5tyxrH4aJ27VkfTFHR9q1pWZ`, preserving the latest video/palette baseline.
The exact source copy and ten unchanged JPEGs were imported and published through
the native CMS, with existing drafts and media privacy preserved. The independent
finish reviewer opened all four staged-public captures, returned **SHIP**, and
confirmed the old desktop-width conflict resolved. The final canonical Chrome
checks also passed at 390/1440px: 350/672px columns, uncropped ordered images, real
Jost/Nunito glyphs, visible focus, no overflow/page errors and index navigation.
Screenshots and bound approval records are in ignored
`.local/fashion-production-20261106/`; production results, gateway correction,
temporary-session revocation and limitations are in `docs/circle-of-fashion.md`.
This does not approve the wider main-checkout design, P22 deployment or a whole-site
accessibility audit. Existing `DESIGN.md` and design tokens were not changed.
