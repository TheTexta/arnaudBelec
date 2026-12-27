---
name: Arnaud Belec — Journal and Administration
description: Black-and-tan journal/preview with a separate monochrome native admin; not the photograph-page identity.
colors:
  paper: "#090807"
  panel: "#141210"
  ink: "#eadfce"
  title: "#c69b69"
  muted: "#b5a895"
  line: "#7d6a52"
  accent: "#d65b4b"
  danger-text: "#f5a195"
  error-bg: "#261512"
  error-text: "#f5b4a8"
  editor-menu: "#211b15"
  editor-hover: "#33291e"
  public-chalk: "#f4f5f3"
  public-blue: "#c4d4ed"
  public-lilac: "#d4cce5"
  public-rose: "#e1cbd2"
  public-butter: "#eee6b5"
  public-ink: "#25334b"
  public-muted: "#485771"
  public-accent: "#204cd6"
  public-video-ground: "#dce0e5"
  public-home-field-ground: "#e3e3dc"
  public-fashion-field-ground: "#e7ded9"
  home-fluid-a: "#ff278f"
  home-fluid-b: "#ffe52f"
  home-filler: "#c8e6ff"
  home-ink-dark: "#000000"
  home-ink-light: "#ffffff"
typography:
  home-display:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(40px, 5.2vw, 72px)"
    fontWeight: 400
    lineHeight: 1.15
  home-display-mobile:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(40px, 10vw, 64px)"
    fontWeight: 400
    lineHeight: 1.15
  home-label:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(22px, 2vw, 30px)"
    lineHeight: 1.3
  home-label-mobile:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "26px"
    lineHeight: 1.3
  public-body:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "20px"
    lineHeight: 1.7
  public-navigation:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "20px"
    lineHeight: 1.7
  public-caption:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "18px"
    lineHeight: 1.7
  public-sound-status:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "18px"
    lineHeight: 1.65
  cms-body:
    fontFamily: '"CMS Text", system-ui, sans-serif'
    fontSize: "16px"
    lineHeight: 1.5
  cms-note:
    fontFamily: '"CMS Text", system-ui, sans-serif'
    fontSize: "14px"
    lineHeight: 1.5
  cms-display:
    fontFamily: '"CMS Display", "CMS Text", sans-serif'
    fontSize: "28px"
    lineHeight: 1.15
  public-display:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(48px, 7.8vw, 96px)"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "-0.035em"
  public-headline:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(44px, 7vw, 88px)"
    fontWeight: 400
    lineHeight: 1.1
    letterSpacing: "-0.025em"
  public-project-title:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(26px, 3vw, 38px)"
    fontWeight: 400
    lineHeight: 1.25
  display:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(44px, 6vw, 76px)"
    fontWeight: 400
    lineHeight: 1.12
  headline:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(38px, 5vw, 64px)"
    fontWeight: 400
    lineHeight: 1.15
  title:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(32px, 4vw, 44px)"
    fontWeight: 400
    lineHeight: 1.2
  entry-title:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "clamp(26px, 3vw, 36px)"
    fontWeight: 400
    lineHeight: 1.25
  name:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "24px"
    fontWeight: 500
    lineHeight: 1.25
  body:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "18px"
    lineHeight: 1.8
  field:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.6
  button:
    fontFamily: '"P22 Cezanne Pro", cursive'
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.65
rounded:
  control: "2px"
spacing:
  field-gap: "8px"
  action-gap: "10px"
  compact: "12px"
  group: "16px"
  inset: "20px"
  section: "24px"
  navigation: "28px"
  block: "32px"
  major: "48px"
components:
  button:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-primary:
    backgroundColor: "{colors.title}"
    textColor: "{colors.paper}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-primary-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.danger-text}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.field}"
    rounded: "{rounded.control}"
    padding: "11px 12px"
    width: "100%"
  notice:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "20px"
  notice-error:
    backgroundColor: "{colors.error-bg}"
    textColor: "{colors.error-text}"
    rounded: "{rounded.control}"
    padding: "20px"
  public-navigation:
    textColor: "{colors.public-ink}"
    typography: "{typography.public-navigation}"
    height: "44px"
  public-sound-button:
    backgroundColor: "transparent"
    textColor: "{colors.public-ink}"
    typography: "{typography.public-body}"
    padding: "8px 12px"
---

# Arnaud Belec design guide

## Overview

### Public portfolio, December 2026

Use this section for the public site and its previews. For `/cms`, see
[Custom CMS](#custom-cms). The November layouts and public tokens below
describe earlier releases. Current styles are in
`components/site/{portfolio,projects}.css` and `app/blog/journal.css`.

Use Hanken Grotesk for controls and the unnumbered five-link Index,
Instrument Serif italic for artwork titles and La Belle Aurore only for
the opening and Contact. Film controls use fine ivory strokes on a dark mat,
amber progress and DM Mono timecodes.

The opening splits one ivory signature across the panes on black. The pieces
align at 1.78 s and fade between 2.07 s and 2.67 s. The print slides in at
2.30 s. The light and image panes follow, each moving horizontally or
vertically. The gallery takes over at 3.58 s. Reduced motion skips the opening.

Both treatments show the full print at its original aspect ratio. Keep the
dividers 4 CSS pixels wide in the darkest colour of the active palette.
Water moves the surrounding light. Adjacent prints glide sideways as their
frames resize. Choosing a colour or switching edits moves the nearest tiles
first. B&W shows Arnaud's curated photographs.

The top and bottom gradients always darken towards the screen edges.
Use transparent black over the underlying colour, including on Lemon and
Ice. Keep the controls light and the shading fixed while the ink moves.

In Light Leaks, the top and bottom bands must look like ink spreading on
wet paper. Carry colours from the corresponding edge of the photograph
across the divider. Keep the most detail at the seam and soften it towards
the controls. Preserve the uneven panes and fine paper grain. At rest,
let the ink slowly spread and recede at slightly different speeds in each
pane. The paper, photographs and dividers stay still. Reduced motion keeps
the full texture without the flow.

The cursor shows one sampled colour. Three arcs surround it over a colour
target. Close them into a single thin circle on press and over other
clickable elements. Keep the colour visible inside the ring throughout.
Links, controls and neighbouring photos retain their own actions. Never
replace the sample with a solid white cursor.

Each letter in the header finishes its slide
before taking the latest change. Index and Close share the upper left corner.
On desktop the Index pushes the middle row right at its original scale.
On mobile the links rise below the media. The waveform at the upper right
toggles music directly. Its five lines collapse to dots when music is off.

Films pair a screening area with a programme, Fashion centres a contained
look between light strips, Journal pairs a dark artwork mat with `#f6eedb`
paper and `#361807` ink, and Contact keeps the uncropped flower portrait
on a dark green field. Stack artwork first on phones. See `readme.md` for
the current Studio bindings, controls and review URLs.

`public/portfolio/contact-flowers.jpg` is the supplied 1920 × 1273 original
from [Arnaud's Contact page](https://arnaudnaudbel.myportfolio.com/contact),
SHA-256 `293ee73c9327d7f1fff7600968c7a0867d8c5f71509442680894729e5cb269d2`.
The local WOFF2 files and their OFL notices come from the same handoff.

### Earlier homepage, 2026-11-05

The November homepage replaced the album-art layout with four image links
over pink and yellow fluid on pastel blue. The cursor stirred the background.
Only `/` used the `home-*` tokens. Other pages kept their `public-*` tokens.
The change left P22 Cezanne Pro, original images, section layouts, monochrome
admin and font licensing requirements intact.

The implementation used `lib/site/homepage.ts`, homepage rules and mobile overrides in
`components/site/site.css`, `HomeEntrance`, `HomePreview`, `HomeFluid` and
`lib/visual/fluid-renderer.ts`. See `.impeccable/surfaces/homepage.md` for the
layout, publication rules and review.

### P22 typography, 2026-11-05

P22 Cezanne Pro with a cursive fallback replaced Jost and Nunito across the
site, including controls, CMS and previews. Colours, grain, admin themes,
layout, heading sizes and declared weights stayed the same.

The site loaded P22 through `app/site-font.ts` (`next/font/local`, `--font-site`) and
`app/site-font.css`; `app/non-photo-fonts.ts` is a compatibility re-export, and
both legacy font variables alias `--font-site`. Only Regular (400, normal) is
supplied; `font-synthesis: none` prevents fabricated bold/italic faces. Existing
500/600 role declarations do not establish additional supplied font faces.
There is no Google font dependency, font conversion or subsetting.

`app/fonts/cezanne-pro.ttf` is the byte-for-byte owner-supplied `CezannePro.ttf`
from `/Users/dexteryoung/Downloads/p22-cezanne-pro`. Provenance and SHA-256 are in
`app/fonts/README.md`. The package contains no web licence; its fsType 4
preview/print flag does not establish web rights. The owner later confirmed
web use for the November rollout. That approval does not cover redistribution.

After the readability fix, public body text, navigation at both
widths, footer and intro now use (20px/1.7); captions and metadata use (18px).
Project back links use (20px); project reading text uses (20px/1.8) at both
widths. Sound status is (18px/1.65); photo `.text-xs`/`.text-sm` roles are
(18px/1.7). CMS body, fields, actions, labels, navigation and help use
(20px/1.65). Journal dates/captions are (18px/1.7); legacy fields/labels use
(20px), and buttons (20px/1.65). Other Journal reading sizes and all headings
remain unchanged. Source: `components/site/site.css`, `components/cms/cms.css`,
`app/blog/blog.css`, `components/site/portfolio.css`.

The developer reported 49 passing P22 browser checks at 390px and 1440px,
including glyphs on photo and CMS controls. An independent reviewer checked
six captures and cleared only the small-text issue. Final builds and licence
confirmation were pending at that review. See `docs/site-expansion.md`.

### Public pages, 2026-11-04

The November entrance at `/`, `/video`, `/video/[slug]`, `/fashion` and
`/fashion/[slug]` used `public-*` tokens. Photography moved to `/photos` and
kept its palette renderer and `/photos/[filename]` links. Journal kept its
warm colours with a faint background texture. `/admin` and `/cms` omitted it.

Album covers on the owner's Spotify playlist inspired the muted pastels
and blue and yellow accents. See `components/site/site.css`,
`lib/visual/atmosphere.ts`, `lib/visual/bloom-shader.ts` (`BLOOM_DEFAULTS`) and
`components/site-effects/` and `.impeccable/surfaces/site-expansion.md`.

### Custom CMS

`/cms` uses the shared Dexter workspace. Set body text in Red Hat Text at
16px/1.5 and headings in Red Hat Display. Keep the compact editor, square
controls and black, white and grey palette Arnaud chose for administration.
Use workspace colours for fields, rules, secondary text, selection, caret
and focus. Show status in text. Preserve the original colours of media.
Omit decorative gradients, cards and motion.

Follow the system theme unless the user selects Light or Dark. Remember
that choice. Private previews follow the public pages. These rules apply
only to `/cms`, leaving the CMS-disabled photo admin unchanged.

See `lib/shared-cms/`, `components/cms/Studio.tsx`, `components/cms/cms.css`
and the [CMS guide](docs/custom-cms.md).

## Earlier design specifications

The rest of this document records earlier designs. The black-and-tan
Journal borrowed its colours and geometric headings from Arnaud's
[old Adobe Portfolio](https://arnaudnaudbel.myportfolio.com/). It used
Jost for headings and Nunito Sans for text and controls. The owner approved
these alternatives. The site did not copy Adobe fonts or reference images.

The Journal, private preview, `/admin` and `/admin/posts` shared these styles.
Public photographs kept their own palettes, even when linked from the admin.

Evidence: `app/blog/blog.css`, `app/non-photo-fonts.ts`, `app/blog/layout.tsx`, `app/admin/layout.tsx`, `app/admin/admin-access.tsx` and `app/admin/posts/block-editor.tsx`. Direction: `.impeccable/surfaces/app-blog.md`; durable scope: `PRODUCT.md`. Local reference snapshots live at `.local/old-site-{home,contact,tableau,root}.png`. No new shipping rasters belong to this system.

## Colors

### Homepage scope

The `home-fluid-a` and `home-fluid-b` tokens are the two pigment defaults;
`home-filler` is the solid ground between them. Payload Site settings can replace
all three with validated six-digit hex colors. These are fluid compositing inputs,
not the old seven-color home atmosphere. `homeInk()` selects `home-ink-dark` or
`home-ink-light` from filler luminance (threshold .179). Name, labels and intro
sit on solid filler, never directly on unpredictable moving pigment.

### Public extension scope

The `public-*` frontmatter entries record the implemented shell colors: blue home
ground, lilac fashion ground, cool-grey video ground, dark-blue ink/muted copy and
cobalt interaction accent. Chalk supports the skip link; rose/butter are the
shell's pastel vocabulary. Shader profile colors are separate compositing inputs,
not a replacement text palette: home uses `#dbe4ec`, `#c8d5e6`, `#d3c8e0`,
`#dfc4c7`, `#eee2b5`, `#244ce8`, `#f5d632` over its field ground, with wash/accent
opacity (.64/.64). Video uses (.58/.46), fashion (.60/.44); their exact seven-color
profiles remain in `lib/visual/atmosphere.ts`, not synthesized ramps. Journal
retains paper/ink/tan, with profile opacity only (.045/.035) and no point lights.
Shell grounds remain visible if the renderer is absent; field grounds belong to
the fixed atmosphere, not media or controls.

Warm near-blacks support tan geometry and cream reading text; red is a restrained state color. Frontmatter is the normative palette; names below explain placement.

The sidecar's eight-step tonal ramps are synthesized OKLCH swatch aids required by the documentation panel, not additional implemented CSS colors. Component snippets resolve shell-local color variables to literal values so they can render independently; approved font variables remain live-bound when available.

### Primary
- **Tan title:** nameplate, journal headings, filled primary actions, focus outlines, selection, caret and native progress accents.
- **Red accent:** error borders rather than a decorative page wash; lighter danger and error text remain separate legible state colors.

### Neutral
- **Paper black:** full-page ground and recessed form fields.
- **Panel black:** login, writing document, notices and code/media backing.
- **Warm ink:** body text, ordinary controls and the primary-action hover fill.
- **Muted sand:** dates, captions, excerpts, help and read-only field text.
- **Brown line:** single-pixel rules and control outlines.
- **Error background / error text:** paired error notice treatment; danger text marks destructive actions.
- **Editor menu / editor hover:** BlockNote menu and hovered-item grounds.

Keep photograph backgrounds in the colours sampled from each print.

## Typography

### Homepage scope

Use `home-display` and `home-label`, switching to their mobile roles at (700px)
and below. Intro retains `public-body` (20px/1.7) with a (40ch) measure. All use
the Regular P22 face with font synthesis disabled.
These entrance roles supersede `public-display` only on `/`.

### Font change, 2026-11-05

See [P22 typography](#p22-typography-2026-11-05) for the sizes and line
heights that replaced the Jost and Nunito settings below.

### Public extension scope

The approved Jost / Nunito Sans pairing is also self-hosted for the public website
through `app/non-photo-fonts.ts` and the website layout. The older "layouts only"
statement below is historical. Use `public-display` for the entrance,
`public-headline` for project index/detail headings and `public-project-title`
for linked work titles. At (700px) and below, entrance type becomes
`clamp(44px, 10.2vw, 70px)`. Public nameplates use Jost (400, 24px/1.25), reducing
to (23px); navigation uses Nunito Sans (15px), reducing to (14px). Intro copy is
(16px/1.65, 38ch); project decks are (18–23px/1.6, 52ch); project reading text is
(18px/1.8, 68ch), reducing to (17px). No proprietary font binaries are bundled.

The original Journal and admin layouts used `next/font/google` to self-host
Jost for headings and Nunito Sans for text and controls. Jost fell back to
Futura PT, Futura and sans-serif. Nunito Sans fell back to Proxima Nova
and sans-serif. The site bundled neither Futura nor Proxima Nova.
Next.js generated aliases for the font families listed in the frontmatter.

### Hierarchy
- **Display / headline / title / entry title:** use the fluid frontmatter roles for the journal index, article, admin heading and journal list respectively.
- **Name:** medium-weight nameplate; reduces to (22px) on phones.
- **Article body:** bounded to (68ch), with frontmatter body size and leading; reduces to (17px) at the mobile breakpoint. Intro copy is (18px / 1.7), bounded to (48ch); article decks are (20px / 1.7).
- **Article subheadings:** Jost (500 / 1.3); h2 (30px), h3 (25px), h4–h6 (21px).
- **Fields / labels / buttons:** use their explicit roles, including (16px) editable field text. Title textarea uses Jost (400), fluid (28–42px), leading (1.2).
- **Supporting copy:** muted (14px / 1.6); dates use tabular numerals and leading (1.7). Inline code alone uses ui-monospace / monospace.

Articles, sign-in, admin forms and previews shared the same two fonts.

## Layout

### Homepage scope

Desktop uses a (24-column / 16-row) irregular grid, rows
`minmax(36px, 3.8svh)`: largest Photography left-centre, small Journal upper-centre,
tall Fashion upper-right and wide Video lower-right. At (700px) and below it
becomes a staggered vertical sequence: Photography (88%), Journal (57%), Video
(78%), Fashion (51%) wide, with (36px) gaps. Originals retain their aspect ratios
with `contain`; no equal-card shells or cropped portfolio images. Contact and
explicit opt-in sound remain below the scene. The historical entrance layout
below is superseded, not the project index/detail layouts.

### Public extension scope

The entrance pairs a flexible image column with a (150px) route index, fluid
(20–80px) side inset and (24–80px) column gap. The figure is (88%) wide, original
ratio, capped at (53svh). At (700px) and below, the index becomes a wrapping row,
the figure fills its column and caps at (48svh). Project pages cap at (1440px);
their twelve-column list staggers entries across columns (1–9), (5–12), and
(2–10), with (88px 32px) gaps. Mobile stacks entries (56px apart). Detail reading
caps at (880px); two-column galleries with (40px 32px) gaps collapse to one column
with (32px) gaps. Project images/video use `contain`, original ratios and an
(82svh) ceiling. Header, footer, contact and sound controls wrap rather than clip.

Journal outer padding is (36px clamp(20px, 5vw, 80px) 96px); admin is (32px clamp(20px, 4vw, 56px) 64px). Navigation is a wrapping, space-between row with a bottom rule and (24px) bottom padding. Admin content caps at (1200px); the journal list at (1040px), article at (880px), article header at (720px), writing document at (960px), login at (440px).

Journal entries pair a (150px) date column with flexible content and a (28px) gap. The index begins (88px) below navigation. At widths at or below (600px), entries become one column with a (10px) gap, index top space becomes (52px), article top space becomes (40px), and shell top padding becomes (24px). Navigation gaps reduce from (28px) to (20px). Actions wrap with (10px) gaps; editor toolbar and preview banner also wrap rather than overflow.

The editor document uses fluid (20–64px) inset, replaced by (20px 16px) on phones. The toolbar sticks to the viewport top with an opaque paper ground, bottom rule and z-index (20). BlockNote has intentional negative outer margins and internal left padding for block handles; preserve the mobile overrides rather than applying a global card inset.

## Background effects

### Homepage scope

Home replaces the old atmosphere with a lazy Three.js GPU fluid solver adapted
from MIT-licensed Pavel Dobryakov: seeded opening, curl/vorticity, pressure
projection and pointer splats. Two pigment weights composite over filler; this
is not simulated by CSS animation. Budgets: simulation (112), dye (384), long
target dimension at most (768), pressure iterations (14), pixel ratio at most
(1.5), display buffer at most (2,000,000 pixels). The fixed home-only canvas is
inert, aria-hidden and pointer-transparent beneath sharp HTML/media. No shadows,
touch interception or cursor replacement. Hidden tabs pause; teardown disposes;
context loss exposes static CSS fallback and restoration reinitializes. Reduced
motion skips the solver entirely; no-WebGL also retains the static CSS field.
The shared grain/shader description below continues to apply outside home only.

### Public extension scope

The shared photograph shader draws monochrome grain in linear light, dithers
the output and adds 4 CSS pixel glow cells. `BLOOM_DEFAULTS` sets strength
to .035, grain size to 1 CSS pixel, speed to 1 and the palette to seven colours.
The pixel ratio tops out at 1.5 and the buffer at 2,500,000 pixels.
Orb noise refreshes every 60 ms.

Three.js loads after mount. The fixed background sits behind text and media.
It ignores pointer events and stays out of the accessibility tree. A passive
listener moves the background waves for non-touch pointers with strength
18, or 6 in Journal. Hidden tabs pause animation. Reduced motion disables
waves and redraws only on changes. CSS gradients cover loading, WebGL failure
and context loss. Unmounting frees the resources. Photography uses its own
renderer. Admin and CMS pages skip these effects.

Colour and 1px rules separate the page, document, fields and notices.
BlockNote menus keep their own shadows. The stylesheet defines no shared
motion or transition scale.

## Shapes

### Public extension scope

Sound and viewer controls have square corners, transparent backgrounds and
1px outlines. Their minimum height is 44px. Pressed sound controls use a 2px
outline. The Journal corner radius applies only to Journal controls.

Journal controls, login, notices and the document use the corner radius in
the frontmatter. Rules and field outlines are 1px. Entries sit in open rows.
Quotes have a tan left rule. Dashed outlines mark unavailable media.
`object-fit: contain` preserves aspect ratios up to a height of 85vh.

## Components

### Homepage: section image-links and settings

`HomeEntrance` / `HomePreview` retain all four labeled section links even without
images. Each slot independently supports text-only, a published catalogue thumbnail
or a verified native image. Hover underlines the label; keyboard focus uses
current contrast ink (3px outline, 7px offset). Solid filler backs the name,
labels, intro and explicit unavailable-media status; media stays sharp and still.

Payload Site settings saved images and three colours together. Only published,
active references made images public. Drafts, autosaves and older versions
granted no access. At design review the migration still awaited deployment.
Fields, access rules and the monochrome admin stayed unchanged.

### Public extension: navigation, media, sound and garment views

`SiteShell` / `SiteNavigation` share Photography, Journal, Video and Fashion links;
the entrance uses its own route index instead of a duplicate header. Active links
use `aria-current` and a (2px) underline; hover underlines links. A focus-revealed
skip link targets the public content. Public focus is cobalt (2px, 5px offset),
warm tan on Journal and black on the photo header; sound controls retain their
current-color (2px, 4px offset) focus treatment.

`ProjectIndex`, `ProjectDetail` and `ProjectMedia` show published catalogue
and `nativeMedia` items with captions, dates and credits. Show a message
when a collection is empty, loading or unavailable. If a preview fails,
link to the original file. Audio uses native controls. Uploaded videos keep
native controls until the film player loads. Playback starts on request.

`MusicToggle` and `SoundControls` provide separate music and colour-sound
opt-ins, labeled volume and live status. No hover sound or automatic start/resume;
native media pauses ambient music. Music requires an owner-supplied authorized
track; playlist access confers no music rights. `TurntableViewer` is an ordered
photographic sequence, not 3D reconstruction: sideways drag, Left/Right and
Home/End keys, Previous/Next/Reset buttons and announced frame/loading status.
Only the selected frame is requested, drag updates are capped at (120ms), and a
single frame is a still rather than a misleading interactive control.

### Buttons
Compact outlined actions with a (44px) minimum height. The ordinary button uses ink on transparent ground with a line-colored border; hover changes text and border to tan. Primary buttons invert tan against paper, then ink against paper on hover. Danger buttons change text to the lighter danger token, not a filled red background. Disabled controls use opacity (.5) and a not-allowed cursor.

### Fields

Place each semibold label 8px above its field. Use the field padding, radius
and colours in the frontmatter and a minimum height of 44px. Use muted text
for placeholders and read-only values. Fields, links and buttons share a
2px tan focus outline with a 4px offset. Title fields use display type,
grow with the text and allow vertical resizing.

### Panels and notices

Frame the login and editor with borders. Give the login panel 32px padding
on desktop and 24px on phones. Notices use the component padding and border.
Errors use the accent border and error background and text colours. Post rows
have a top rule and allow actions to wrap.

### Navigation
The original public header paired Arnaud's name with Photographs and Journal.
`AdminAccess` in `app/admin/layout.tsx` kept the same admin navigation across
Photographs (`/admin`) and Journal (`/admin/posts`). It included View site
and showed Sign out after login. The active link used `aria-current="page"`.
Active and hovered links had a tan underline and tan text. Keyboard focus
kept its outline. Keep the shared login, exit confirmations and server
access checks.

### Journal, editor and private preview
List the date, title and excerpt for each entry, with fine rules between
entries. Use the article renderer for private previews and label the preview
above the text. Distinguish saving, unpublished changes and publishing in the
toolbar. BlockNote used the body font and editor colours, tan selection and
tooltips, and dark menus and hover states.

## Review notes

The November review covered synthetic desktop and mobile screenshots.
It did not test production content or film playback, or approve deployment.
Use published catalogue or `nativeMedia` references. Keep `public/test-image.jpg`
and review captures out of the portfolio. The playlist grants no rights to
copy album covers or music. Do not bundle unlicensed fonts or old-site imagery.

The Journal review covered login, posts, photos and private previews in
`.impeccable/review/`. `desktop.png` and `mobile.png` show the editor.
`denied-mobile.png` shows denied access. The reviewer accepted the design
and later cleared two fixes for leaving or cancelling uploads. Those checks
covered only those fixes. `review.md` and `design-verification.md` describe
the earlier cream design.
