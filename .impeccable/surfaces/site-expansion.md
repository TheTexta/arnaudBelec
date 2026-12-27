---
version: 1
slug: "site-expansion"
primary_target: "components/site"
related_targets: ["app/(website)", "components/site-effects", "components/site-audio"]
---

# Public portfolio expansion

This brief covers Arnaud Belec's photography, films and fashion projects.
Journal has its own reading layout. The editor uses a monochrome theme.

## Direction contract

**THESIS:** Follow colour through a photographic sequence.
**OWN-WORLD:** Show the full print. Use the darkest palette colour for the dividers. Water moves the surrounding light. Set controls in Hanken Grotesk, captions in Instrument Serif and the signature in La Belle Aurore.

**STORY:** Pick a colour, drag, switch edits or use the Index to find a project and return to the same frame.

**FIRST VIEWPORT:** The signature aligns across the panes on black. The centre photograph enters before its neighbours. Keep Index at the upper left and sound at the upper right.

**FORM:** `seed: none (pinned)`. Light Leaks is the default. Use `?variant=A` for Gradients in the same gallery.

**FINISH:** Review the portfolio, record the result, update `DESIGN.md` and document the source of each image shipped with the site.

## Historical direction (superseded)

**THESIS:** An album sleeve inspired the original entrance to Arnaud's work.

**OWN-WORLD:** User-pinned Spotify playlist `7sEhYBYXqUw7BvapE6A5D3`: muted chalk, powder blue, faded lilac, dusty rose and pale butter; occasional electric-blue/yellow interruptions. Reuse the existing photo-page pixel grain, dithering and pixelated glow. Use Arnaud's actual published imagery, never album-cover copies. Controls and original media stay sharp.

**STORY:** Enter at `/`, then choose Photography, Journal, Video or Fashion. Show only work Arnaud published through the CMS. Say when a section is empty.

**FIRST VIEWPORT:** Arnaud's name and a spare route index surround an atmospheric photographic field, with soft colour bleeding, a small bright accent and slow wave-like motion behind readable text. Mobile keeps the same image-first rhythm without horizontal overflow. Contact anchors the close.

**FORM:** Arnaud chose the shared texture. Photography and Journal kept their own colours. `seed: none (user-pinned)`.

**FINISH:** The same review and image credit requirements applied.

## Implementation, 2026-11-04

On 2026-11-05 the site, CMS and previews switched to P22 Cezanne Pro
with a cursive fallback via `app/site-font.ts` and shared
`--font-site`; legacy display/text aliases point to it. Regular (400, normal)
only, with synthesis disabled; no Google fonts, conversion or invented faces.
Heading sizes, declared weights, composition, colors and grain are unchanged. References
to Jost/Nunito in this dated record describe the prior implementation. The
owner-supplied original is local wiring, not proof of web licensing; owner
confirmation of appropriate self-hosted web rights is required before deployment
or distributing the font asset. See `app/fonts/README.md`.

The 2026-11-05 readability fix set body text, navigation, footer and intro
to 20px/1.7, including mobile navigation. Captions and metadata used 18px,
project reading text (20px/1.8), sound status (18px/1.65), and photo small-text
roles (18px/1.7). CMS body and operating text are (20px/1.65); Journal dates and
captions (18px/1.7), legacy fields/buttons (20px). Headings and the owner-selected
Regular-only face are unchanged. These current values override the old small
roles recorded below.

The reviewer cleared the synthetic desktop and mobile screenshots only.
The `public-*` additions in `DESIGN.md` and `.impeccable/design.json` left
the Journal and admin rules intact.

- **Routes:** `/` is the separate photographic entrance; `/photos` and existing
  `/photos/[filename]` retain their native palette renderer. `/video` and
  `/fashion` have staggered editorial indexes and individual project details.
  `/blog` keeps black/tan reading colors beneath restrained shared texture.
  `/admin` and `/cms` receive no public atmosphere; CMS stays monochrome.
- **Composition:** desktop entrance has a large Jost name, image field and narrow
  route index; mobile uses a wrapping route row and full-width contained image.
  Project lists stagger on twelve columns, stacking at (700px); details separate
  original media, reading copy, credits and views rather than equal-size cards.
- **Material:** muted album-art pastels, not Spotify UI. Source authority is
  `components/site/site.css`, `lib/visual/atmosphere.ts`, and `BLOOM_DEFAULTS` in
  `lib/visual/bloom-shader.ts`. The real shared photo grain/dither shader adds
  background-only waves and intermittent blue/yellow light. It loads lazily,
  stays inert behind crisp text/media, stops in hidden tabs and freezes under
  reduced motion; plain CSS gradients are the fallback, not equivalent grain.
- **Interaction:** approved self-hosted Jost/Nunito Sans; visible keyboard focus,
  skip link and wrapping (44px) controls. Sound remains explicit opt-in; native
  media pauses ambient music without automatic resume. Garment views are supplied
  image sequences with drag, arrow/Home/End keys and Previous/Next/Reset controls,
  not generated geometry. Unconfigured/empty states do not fabricate work.
- **Assets:** no new shipping raster assets. Real content comes from published
  catalogue/nativeMedia references. Existing `public/test-image.jpg` remains
  unchanged and local-fixture-only. No copied album covers, proprietary font
  binaries, licensed-music claim or 3D-reconstruction claim.

## What the tests covered

The developer reported 49 passing P22 browser checks at 390px and 1440px,
including glyphs on photo and CMS controls. The reviewer checked six captures
and cleared only the small-text issue. At that point final builds and licence
confirmation were pending. See `docs/site-expansion.md`.

Pre-Cezanne local captures: `.local/site-expansion-browser/home-{1440,390}.png`,
`journal-390.png` and `fashion-detail-390.png`. The accompanying `result.json`
reports 45 checks passed using real production-cached Jost/Nunito WOFF2 supplied
through Next's local test stub. Those checks predate P22. They used synthetic
content and skipped empty sections, inline Journal media, media transfers
and film playback. The review did not assess contrast, external services or
motion. Keep the captures out of the portfolio. They grant no deployment approval.
