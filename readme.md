# Arnaud Belec

Arnaud Belec publishes photographs, films, fashion projects and Journal entries
through a [private CMS](docs/custom-cms.md). To run the site locally, see
[Requirements and local development](#requirements-and-local-development).

## Routes

| Page | URL | Older links |
| --- | --- | --- |
| Photography | `/` | `/photos` redirects here. `/photos/<filename>` opens the published photograph or returns 404. |
| Films | `/video` | |
| Fashion | `/fashion` | |
| Journal | `/blog` | |
| Contact | `/contact` | `#contact` opens Contact. |
| Studio | `/cms` | `/admin` redirects here. |

## Reviewing and editing the portfolio

### Gallery controls

`/` opens Light Leaks. Use `/?variant=A` for Gradients.

| Action | Controls |
| --- | --- |
| Skip the opening | Click, tap or press Escape. Press R to replay. |
| Compare treatments | Press V. |
| Browse photographs | Drag, scroll horizontally, use Shift + wheel or press Left or Right. |
| Follow a colour | Select a colour in the print or a light pane. Press Backspace to retrace your choices. |
| Switch between B&W and Colour | Select the corner tile or press B. Each edit remembers your position. |
| Open the contact sheet | Select the counter, swipe up or press Up. |
| Close the contact sheet | Choose a thumbnail, swipe down or press Escape. |
| Open the Index | Select Index at the upper left or press I. |

The contact sheet opens at the current photograph. Swipe horizontally to
browse the thumbnails or down on the strip to close it. If a photograph
fails to load, the sheet stays open so you can choose another one.
Without JavaScript, use the arrows and the corner link to browse.

### Sound

Music starts off. Select the waveform at the upper right to play or pause it.
When off, the five lines collapse to dots. The button stays disabled until
the CMS supplies an authorized ambient recording. Other players pause the
music while audible. Muting a native player or setting its volume to zero
lets the music resume if it was playing before and no other player is audible.
Pausing a YouTube video and pressing Play again keeps your sound choice.
When the video returns to view after you scroll away, it plays silently.

### Colour and motion

Three thin arcs rotate around the live colour sample and join on press.
Over links, controls and neighbouring photographs the arcs close into
a ring. The centre still samples the gallery, but clicking follows the
control’s own action. Away from the gallery, keep the last sample or use
the palette glow if there is no sample yet.

The cursor samples the current print or light pane. The header names the
closest colour in the destination photograph’s palette, keeping the photograph
a surprise. The keyboard control names the colour it follows, too. Hovering
over a neighbouring photograph still shows its title. Each character finishes
its slide before taking the latest colour, title or hint.
Reduced motion keeps the arcs still and updates the text immediately.
Touchscreens use gestures without a custom cursor.

Each photograph has one to seven extracted colours. Outside Films, the
current print sets the site palette even with sound off. `lib/gallery/song.ts`
matches approved swatches and uses weighted CIELAB distance and saturation
for new ones. To check the seven palettes, start at `/?palette=lemon`
or use `indigo`, `magenta`, `ice`, `vermilion`, `violet` or `midnight`.
Within each family, the three most common swatches tint the field, glow and
flare in the light leaks and both bands. A pinned `?palette=` preview uses
the family's original colours. The B&W edit keeps its neutral light.
The centre print and its neighbours retain their original colours.

Light Leaks carries the top and bottom edges of the print into the bands
like ink on wet paper. Flat edges show more of the palette. After the
gallery settles, the ink moves slowly beneath a fixed grain. Reduced
motion keeps the wash still. Across all palettes, pinned previews and
the B&W edit, a fixed black gradient darkens the top and bottom edges
behind the light controls.

Run `node scripts/validation/check-gallery-colour.mjs` with Playwright Chromium
to compare dragging and stepping with opening each destination directly.

The opening slides the print and light panes vertically or horizontally.
Empty panes stay black until the gallery can draw them. The opening draws
the dividers and sliding images on one canvas so the print cannot show
through a scaled edge.
The centre print appears as soon as it decodes. Neighbours can load later.
Previous and next photographs glide sideways as their frames resize.
Each arrow press counts, even while a photograph loads. If you press again
mid-slide, the row continues from its visible position. A worker prepares
the light for nearby prints using five small samples of each photograph.
The gallery keeps up to six light layers, independent of which neighbours
have loaded. It reads a full frame of pixels only when the water needs it.
If the light is still pending or the worker is unavailable, the gallery draws
the same light locally without waiting for the worker.
Other changes, including Backspace and thumbnail jumps, move each tile
separately. The tiles nearest the B&W/Colour button or the colour you select
move first.

When you follow a colour, the gallery starts the transition with a gradient
from the next photograph’s palette. A blurred preview appears if it loads
first. The full print fades in when ready. Reduced motion skips the fade.
If the gallery already has the full print, it skips both placeholders.
If a photograph fails to load after you move on, Backspace skips it and
returns to the last available photograph.

Pointer entry and small tremors leave the water still. Continuous movement
leaves a light wake every six CSS pixels, including slow movement. A touch
or the end of the opening can still trigger a stronger ripple. Only the
surrounding light ripples. All visible prints and dividers stay fixed.

### Index

On desktop the Index pushes the live middle row right at its original scale.
The right edge moves out of view, while the bands, gallery water and film
playback continue. Click outside the rail or press Escape to close it without
activating the underlying page. On mobile the links rise beneath the media.
The gallery hint and B&W/Colour tile stay visible while the Index is open;
the tile and other background controls stay inactive.

Choose Photography to keep the current print. To change it and close the
Index, swipe across the print, press Left or Right, or select a colour or
visible neighbour. On desktop you can also use the arrows beside the counter.

Hover or tab to preview a section. In the gallery, both images slide together
within the visible print. Each slide finishes before the preview and highlight
move to the last link you reached. Moving across several links shortens the
next slide and skips the intermediate ones. Returning to the current link
brings the live page back. On touchscreens, tap once to open a section.

Photography expands in the centre. Films enters from above, Fashion from
the right, Journal from below and Contact from the left.

When you change sections, each pane pushes its contents out along one axis.
Panes start up to 180 ms apart and finish by 910 ms. The 4 CSS pixel dividers
then settle over 350 ms. Arrows and drags follow reading order. On mobile,
opening Fashion from the Index moves the dividers first, then pushes upward.
The site uses browser View Transitions where available. Reduced motion skips
the opening, transitions and pointer refraction. Navigation and history still work.

The page session remembers the photograph ID, edit, variant and recent trail.
Return links can specify `photo=<published ID>&mode=all|colour|monochrome`.
When you open a photo link, the address follows the print and edit as you
browse. Reloading restores both. The tab title follows the selected print.

### Edit the portfolio in Studio

Studio uses the Dexter workspace and Lexical editor. It saves private drafts
and version history as you work. Publish when ready. See the
[editor guide](docs/custom-cms-editor.md) for previews, conflicts and restores.
To delete a published Journal post, unpublish it first and confirm its exact
title. Deletion removes the post and its versions. Media and newsletter
receipts remain.

With `ARNAUD_SITE_EXPANSION_ENABLED=true`, **Photographs** lists published
prints below the upload queue. Search by title or ID. Select a thumbnail
to open the print on the public site. If the catalogue fails to load, select
**Retry photographs**. Your upload queue stays in place.

Use **Media** to inspect images, films and audio or edit descriptions and
captions. Each page shows up to 12 files with their full filenames.
Browsing files never publishes them. File deletion is disabled.

Set the opening print under **Site settings → Homepage gallery → Featured photograph**.
If you leave it blank, the site checks the homepage Photography slot, the first Colour
photograph and the first published photograph, in that order.

The gallery shows Colour first, then Monochrome, in the order you set.
Photographs in both lists or neither follow in catalogue order. Each appears
once. B&W and its contact sheet show only the curated B&W selection.
If no Colour edit exists, **All** returns to the full catalogue.
Colour matching stays within the active edit.

Set optional images under **Site settings → Index previews**.
Opening the Index requests published image URLs from
`/api/index-previews` without caching. The bundled Contact portrait is
available while that request runs. Photography prefers the selected print.
Without a selection or override, Photography uses the gallery's opening
photograph, Films uses a still from the published programme, Fashion uses
published project imagery, and Journal uses a published entry's artwork.
Missing images fall back to the opening photograph and then the bundled
portrait. Contact always uses the bundled porch portrait and configured
address and links. Leave the address blank to hide the email actions.

### Films, Fashion and Journal

Choose the featured video and screening order under **Site settings → Films programme**.
The Films page samples the cover, a still or a video frame for the bands, programme,
notes and Index. Use `?palette=` to override those colours for review.
Studio supports custom palettes for Fashion and Journal.

`/video?film=<slug>` selects a published film, including one outside the
100 newest entries. **Hide details** keeps that film selected. Choosing Films
or Journal in the Index returns to the opening film or the newest entries.
Films with only a cover show the poster without playback controls.
Left and Right move through the programme or the open
archive unless a player or form has focus. Back and Forward retrace film
selections, including rapid steps. Select Watch to load the player.
In the player, Left and Right seek five seconds. Uploads and YouTube share
sound and fullscreen controls where supported. Uploads use native controls
until hydration. While a film loads, its still supplies the background gradient
if available.

On Fashion, **Collection details** opens the first collection’s own page
with the full notes. Select a photograph in the grid to open that look.
Browse with the arrow keys or swipe. Each new look starts at the photograph,
above any garment views. In the ten-look carousel, only the current caption
appears.

Journal draws covers and artwork from published entries and groups dates
in UTC. Captions appear below the artwork so they can wrap without covering
the photograph. Private previews use authenticated media URLs. Server settings
control newsletter eligibility. The queue handles delivery.

## Requirements and local development

Use Node **24.22.1** from [`.nvmrc`](.nvmrc) and npm; `package.json` also accepts
`^22.23.4 || >=24.22.1`. Install the locked dependencies from the repository root:

```sh
nvm use # If using nvm; otherwise select Node 24.22.1 with your version manager.
npm ci
npm run dev
```

Open the local URL printed by Next.js (normally `http://localhost:3000`).
Without `.env.local` or service settings in your shell, the public pages show
empty collections and default settings. The site ships without a demo
catalogue, database or sign-in service.

### Preview the November catalogue

If you already have the authorized November files under `.local/`, run:

```sh
node --import tsx scripts/portfolio/prepare-local-preview.mts
PORTFOLIO_PREVIEW=1 npm run dev -- --hostname 127.0.0.1 --port 3107
```

The preview uses the November publication records, WebP derivatives and the
verified XIX clip in ignored `.local/portfolio-preview/`. It uses default site
settings and intake photo groups. It does not download, publish, or change
CMS records. The preview reader is disabled in production and on Vercel.
Keep the intake, derived files and QA captures private. Use the normal dev
command to test CMS integration or read from a configured backend.

### Connect a development backend

For an authorized development Supabase instance, copy `.env.example` to the
ignored `.env.local` and replace the public URL/anon-key placeholders. Read-only
photography needs only those two values. Photograph administration also needs a
server-only service-role key and an allowlisted Supabase Auth user UUID.
See [photography setup](docs/photography.md#configuration-and-storage).

Keep the CMS, expansion, newsletter, shared media and Journal upload flags off until you
configure each required schema and provider. The CMS needs a restricted
Postgres connection and an exact local origin. Run the
[isolated workspace checks](docs/custom-cms.md) with test credentials only.
Never expose privileged keys as `NEXT_PUBLIC_*`.

## Architecture and design

- Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4 and Motion.
- Supabase owns identity and photograph metadata/palettes. The custom CMS
  uses `pg` against the existing private `arnaud_cms` schema.
  Admin requests use Arnaud's UUID allowlist by default. With server-only
  `CMS_ACCESS_MODE=shadow|shared`, the server calls `cms_has_access` as the
  verified user. See [CMS access](docs/custom-cms.md).
- Photography supports Supabase/R2 originals. Native CMS media remains private
  in R2 and is served through access-checked, short-lived redirects. The optional
  [shared media workflow](docs/custom-cms.md#shared-media) supports resumable
  originals and HLS films in Journal, Video and Fashion.
- `lib/gallery/` and `components/site/gallery/` share frame geometry across
  the opening, print, light and pointer interaction. Canvas uses WebGL2 water
  with a software path and an HTML print fallback. Reduced motion bypasses
  the opening and moving effects. Public fonts and licenses are in
  `public/portfolio/fonts/`. See the [design guide](DESIGN.md).

## Checks and documentation

| Command | What it does |
| --- | --- |
| `npm run doctor` | Checks Node and installed dependencies without changing files. |
| `npm run check:features` | Checks the [feature map](verification/features.json), CMS hashes and browser imports. |
| `npm run check` | Runs the feature checks, ESLint and TypeScript. |
| `npm run lint:fix` | Applies automatic ESLint fixes. |
| `npm test` or `npm run test:unit` | Runs offline unit and integration tests, including the Index sequencing check. |
| `npm run test:coverage` | Reports coverage for the same tests. |
| `npm run verify` | Runs `npm run check`, tests and an offline production build. |

Update `verification/check.mjs` and `verification/imports.mjs` together from the infrastructure toolkit.

Install the browser with `npm exec -- playwright install --only-shell chromium`
(add `--with-deps` on Linux if browser system libraries are missing). Then
`npm run test:e2e` builds offline and checks loopback HTTP routes, gallery
colours and delayed images, and keyboard navigation from the public Index
in headless Chromium.
Run `npm run test:cms:workspace` after the build
for signed-in Chromium checks with synthetic auth and an isolated database.

[Validate](.github/workflows/ci.yml) runs on pull requests and pushes to `main`
or `fix/ci-*` branches. Its `verify` job runs the offline build and checks HTTP
routes and browser navigation against that build. Pull requests to `main`
require `verify`, `Vercel`, `Repair policy` and `Repair release`.

If an expected push run is missing, GMK Reviews can dispatch `Validate` on
`main` with the full 40-character commit SHA as `revision`. In `Recovery verify`,
match the `Checked out recovery revision` log to the missed commit. GitHub
lists the dispatch under `main` even though the job tests the supplied SHA.

The CMS reuses public reads within a render. During a database outage, a warm
instance can serve the last published homepage intro for under five minutes.
The server never caches admin reads, private data or media authorization.
The pool allows three clients and handles idle disconnects without replaying
queries. See [local validation and caching](docs/local-validation.md).

`npm run build` then `npm start` serves a normal production build. Review environment
values first: unlike `build:offline`, this can use configured backends. Builds write
`.next` and need sufficient local disk. Imports, setup, migrations and deployment
are not routine validation commands.

- [Photography, imports and rendering](docs/photography.md)
- [Palette extraction/backfill](docs/palette-extraction.md) · [R2 storage/recovery](docs/r2-storage.md)
- [Custom CMS, Media and rollback](docs/custom-cms.md) · [Postgres gateway](deploy/cms/gateway/README.md)
- [Native HLS pilot, default off](docs/adaptive-playback-pilot.md)
  · Check with `npm run test:media-usage`, `npm run test:cms` and `npm run test:adaptive`.
- [Previous workspace rollout](docs/cms-workspace.md) ·
  [Film publication checks](docs/arnaud-publication-bridge.md).
  Adaptive review checks metadata without reading or processing the master.
- [Legacy homepage settings](docs/homepage.md) · [Page palettes and Video](docs/page-customization.md)
  (earlier public layouts superseded by the portfolio above)
- [Expansion, newsletter and release gates](docs/site-expansion.md) · [Large originals](docs/large-original-operator.md)
- [Content intake](docs/adobe-portfolio-intake.md) · [Project origins](docs/project-origins.md)

Dated records describe past releases. Check the live configuration before
acting. Production changes, email sends, deployments and cleanup each require
approval. Rolling back the app does not restore Journal data.
