# Photography: setup, imports and rendering

The gallery opens at `/`. `/photos` redirects there. `/photos/<filename>`
opens the published photograph or returns 404 for an unknown filename.
An empty or unconfigured catalogue shows no photographs.
`public/test-image.jpg` is for tests only.

## Configuration and storage

For backend-connected development, use an authorized non-production instance:

```sh
cp .env.example .env.local
```

Replace placeholders before starting the app. Next.js and the photograph operator
scripts load this ignored file; do not commit it.

| Purpose | Configuration |
| --- | --- |
| Public catalogue | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Photograph administration/import | Server-only `SUPABASE_SERVICE_ROLE_KEY`; scripts accept `SUPABASE_URL` or fall back to the public URL |
| Admin identity | `SUPABASE_ADMIN_USER_IDS`: comma-separated Supabase Auth user UUIDs |
| New photograph uploads | `ARNAUD_UPLOAD_STORAGE=supabase` by default; R2 is an explicit opt-in |

There is no public sign-up flow. Provision the development Auth user through its
instance's administration tools. Every admin API verifies the Supabase access
token and allowlist; the client shell is not an authorization boundary.
With `ARNAUD_CMS_ENABLED=true`, `/admin` redirects to native `/cms`; otherwise the
photography admin remains available. Disabling CMS does not restore the retired
custom journal writer.

Supabase stores `public.arnaud_photographs`,
`public.arnaud_photo_palette_analyses` and
`public.arnaud_photo_palette_colours`, independently of Elliot's catalogue.
The legacy public Storage bucket is `arnaudbelec`, accepting JPG, PNG and WebP up
to 500 MiB. Canonical originals use `uploads/<uuid>.<extension>`.

The public loader reads catalogue metadata/palettes first. Only when that
catalogue is empty does it fall back to eligible public `uploads/` objects;
bucket-only objects have no extracted palette. Bucket-root files are not listed.
Stored `storage_provider` selects Supabase or R2 delivery per photograph; R2 URLs
use the shared media origin's `/arnaudbelec/` prefix.

Schema changes belong in the ordered [Supabase migrations](../supabase/migrations),
not in app startup/builds. In particular, new MMCQ publication needs the reviewed
[palette compatibility migration](palette-extraction.md#consumers-and-compatibility-migration).
R2 provisioning, credentials, CORS, migration and publication gates are in
[R2 storage](r2-storage.md). Do not infer present provider state or object counts
from its dated rollout receipts.

`npm run storage:setup` verifies or **creates** the Supabase bucket using privileged
credentials. It is an operator action against the configured instance, not an
installation prerequisite or a read-only check. Do not run it on production
without approval.

## Importing photographs

The importer supports multiple files, validates format/size, reads EXIF orientation
and capture dates, and uses the same background-aware MMCQ analyser as uploads.
A supplied capture date overrides EXIF; a `YYYYMMDD-` filename prefix is the final
date fallback. Filenames must be unique in the published catalogue.

Analyse local files without uploading:

```sh
npm run photos:import -- --dry-run path/to/photo.jpg
```

For an explicitly authorized publication, review the destination credentials,
schema and upload provider before omitting `--dry-run`:

```sh
npm run photos:import -- --manifest path/to/photos.json path/to/photo.jpg
```

The manifest is keyed by image argument, absolute path or basename:

```json
{
  "photo.jpg": {
    "title": "A photograph title",
    "altText": "Description of the photograph",
    "capturedAt": "2026-09-23",
    "sortOrder": 1
  }
}
```

This publishes the original, metadata and palette, not a private draft. Preserve
originals and canonical paths; R2 verification/recovery ordering is documented in
[the storage runbook](r2-storage.md#admin-recovery-and-publication).
Use [the guarded backfill workflow](palette-extraction.md#guarded-original-file-comparison-and-backfill)
for existing palettes. `photos:reanalyze` defaults to help; old bare-writer and
`--dry-run` backfill invocations are obsolete.

## Photograph administration and recovery

Choose JPG, PNG or WebP files, edit optional title/alt text/capture date/sort order,
then select **Upload and publish**. The admin date path uses the supplied date or
filename prefix, not EXIF. Browser sampling sends a bounded 256px PNG for palette
analysis; already-open 96px clients remain accepted.

The default Supabase adapter attempts signed resumable TUS transfers in 6 MiB
chunks, bypassing Vercel's body limit. This is implementation, not a compatibility
guarantee: [the recorded Storage v1.14.6 intake](adobe-portfolio-intake.md#photograph-transport-and-recovery)
found signed TUS unsupported and used a separately authorized signed-PUT handoff.
Do not change permissions/providers to bypass a transfer failure.

`lib/admin/photograph-upload.ts` owns batch submit/cancel and typed progress/recovery;
`photograph-upload-browser.ts` owns sampling and Supabase/R2 transfer adapters.
Both the CMS Photographs view and CMS-disabled admin reuse these controls.
Metadata retry can reuse a transferred object while its ticket remains valid.
Rejected publication has provider-specific cleanup; uncertain success must be
reconciled before retrying. Closing the browser can retain unpublished originals.

Confirmed departure stops further preparation, transfer and publication, including
work awaiting preparation. Recovery tickets/objects remain. A publication already
accepted by the server may still complete; leaving does not roll it back. Never
delete retained objects by age alone or treat abandoned uploads as disposable.

## Portfolio gallery, December 2026

The photographic entrance at `/` uses `lib/gallery/` and
`components/site/gallery/`. Links with a published `photo` ID open the
selected print with its own sharing metadata. The gallery and its desktop
Index share one count and one pair of arrows for the active sequence. The
main contact sheet contains the full catalogue; B&W uses the curated subset.

### Sampling and light

The gallery samples the print before drawing water and controls. To find
the next photograph, it compares the sampled sRGB colour with published,
weighted sRGB swatches in OKLab. To choose the site palette,
`lib/gallery/song.ts` uses CIELAB instead.

In Colour, the photograph's
edges supply the texture and intensity of each leak. `lib/gallery/light.ts`
maps that exposure through the active palette's Dark, Glow, Flare and Light
colours. The upper and lower bands run from Field at the outside through
Glow to Flare at the print. Drag previews use the incoming print's palette.
B&W retains neutral bands. Water affects the surrounding light while the
4 CSS pixel dividers stay fixed.

### Index and pointer

The Index moves the middle row while the bands stay in place and water keeps moving.
When a preview slides in or out, the central photograph travels with it.
Only the moving pane uses a temporary copy of the visible crop. Once the
photograph returns, the underlying live row shows through again.
The gallery hint and B&W/Colour tile stay in place during Index navigation.
The tile stays inert until dismissal. Three 1px arcs rotate around the 14px
colour sample every three seconds. Pressing closes the gaps over 135 ms and
holds the ring for 230 ms after release. The rim fills inward to form a 16px
dot over links and exposed neighbours. Touch uses the same selection
coordinates without a custom cursor.

The swatch follows the pointer immediately. Each header character finishes
its slide, then shows the latest character. This also applies when the hint
returns. Reduced motion updates the label immediately and keeps the arcs still.
To find the selected colour or neighbour, subtract the distance the Index
moved the row sideways on desktop or up on mobile.

### Photograph changes

Adjacent prints glide through
resizing windows over 810 ms, shortened by the distance already dragged.
Colour picks and B&W/Colour changes slide each tile independently, starting
nearest the sampled point or corner control. Backspace and thumbnail jumps
use the same slides with a varied stagger. Tiles start up to 180 ms apart
and land by 910 ms, then the dividers settle over 350 ms. Switching treatments
of the same print dissolves over 520 ms. Reduced motion skips these transitions.
A blocked canvas read falls back to the HTML print and available palette.

See [current controls and curation](../readme.md#reviewing-and-editing-the-portfolio).
`npm run verify` includes frame, ink, gesture, selection and palette tests.
For browser review use isolated local data; check the opening and the same
print under both treatments, with WebGL disabled and with reduced motion.
The orb workflows below describe the superseded renderer and are not
acceptance checks for the portfolio.

## Historical: palette scene and interactions

The archive background comes from its central photograph's subdued edge colour;
detail pages use their own photograph's background. Text/focus colours adjust for
contrast. Photos retain their aspect ratios within a 66.667vw frame (viewport
minus 32px on small screens) and an 80vh height limit. Stored edge-colour inline
placeholders preserve dimensions without another image request.

Selecting a swatch ranks the gallery by CIELAB similarity; it does not replace the
central photograph. Matching uses the colour-distance threshold, filling with the
closest eligible photographs to reach five when available. Detail pages also rank
by full-palette similarity. See [extraction and representation](palette-extraction.md#extraction-and-representation)
for palettes of one to seven colours, background exclusion, weights and the
uses of CIELAB and OKLab.

`app/palette-scene.tsx` shares photo measurement, observer cleanup, mutable orb
positions and hover/wiring across archive/detail pages. Animation positions stay
in refs, not per-frame React state. Orbs start outside the photograph, spaced
across the hero's free area; resizing updates collision bounds. Palette weights
set diameters between 75vw and 125vw. Equal shares and single colours use 100vw.

Each orb has a local pointer/drag target at least 44 CSS pixels wide. Mouse, pen
and touch can drag it inside the hero and outside the photo; drift pauses while
held and resumes on release. Movement of at least 6px suppresses colour selection
and its opt-in chord. Click/tap and Enter/Space still activate it; scrolling stays
native outside these targets. Positions/drag state are not persisted.

Selecting an orb brings it to the top of the mounted page's colour stack.
Deselecting reverses expansion without changing stack order; earlier colours can
be brought forward again without duplication. The stack resets on remount.

## Historical: renderer and local regression

`app/bloom-layer.tsx` loads `app/bloom-renderer.ts` after mount. One full-screen
Three.js shader sits below sharp HTML photographs/controls and follows hero scroll
position, allowing the wash to spill into the gallery. It composites gradients in
sRGB, grain in linear light, then screens the orb lights and dithers the output.
There is no bloom postprocessing pass.

Tune the shared `BLOOM_DEFAULTS` in `lib/visual/bloom-shader.ts`, also used by
`components/site-effects/PublicAtmosphere.tsx`: grain strength `0.035`, size `1`
CSS pixel and speed `1`. Grain was inspired by
[bur1alrites' threejs branch](https://github.com/TheTexta/bur1alrites/tree/threejs);
it fades near black to preserve dark backgrounds.

Orbs share a screen-space four-CSS-pixel shape/noise grid, refreshed every 60ms.
Each pulses around its own phase/speed; selection scales the shape without
enlarging its grain cells. WebGL and CSS fallback apply noise before screen
blending. Rendering is capped at pixel ratio 1.5 and 2.5 million buffer pixels.
Hidden tabs skip frames. Reduced motion disables automatic drift/pulse, freezes
noise and makes selection immediate, but permits direct dragging. CSS remains
visible during loading, absent WebGL or context loss; restored contexts resume
rendering, and unmount disposes renderer resources.

After installing app dependencies, run the isolated regression in two terminals:

```sh
node scripts/orbs-fixture.mjs
# In another terminal once the fixture is ready:
node scripts/verify-orbs-browser.mjs
```

The verifier requires Playwright and Chrome; `PLAYWRIGHT_MODULE` can point to an
externally installed module. The fixture uses synthetic catalogue/images, disables
CMS/expansion, ignores `.env` files and blocks external services. It covers archive
and detail at 390/1440px, WebGL/CSS fallback and reduced motion, writing ignored
results to `.local/orbs-browser/`. Stop the fixture afterward.
