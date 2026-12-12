# Adaptive uploaded-film pilot — native HLS, disabled by default

**Local source, 2026-12-12. Not deployed or enabled.** The owner subsequently
selected a **native-HLS-only** pilot. This supersedes the initial tooling-only
fallback: there is now a real opt-in playback adapter and per-child GET/HEAD
authorization route, with the existing original player as fallback. No new HLS
dependency, provider, schema, role, master copy or production operation is added.
The original's 60-second capabilities and independent bounded recovery remain.

No production identity, snapshot, R2 object or master was accessed for this work.
No film is implicitly selected or approved. Dated intake/architecture documents
are not current publication evidence.

## Explicit server-only opt-in

Both existing CMS/expansion flags must be on, plus:

```text
ARNAUD_ADAPTIVE_PLAYBACK_ENABLED=true
ARNAUD_ADAPTIVE_PLAYBACK_PILOT_JSON={"videoId":"EXACT_VIDEO_UUID","mediaId":"EXACT_MEDIA_UUID","generation":"EXACT_GENERATION_UUID","receiptSha256":"REVIEWED_64_LOWERCASE_HEX"}
```

Default is false/blank (`.env.example`). Values are canonical lowercase v4 UUIDs
and the SHA-256 of **all original receipt.json bytes**, not parsed/reformatted
JSON. Extra configuration keys, URLs, malformed/partial config and uppercase
hashes deny. These are never `NEXT_PUBLIC_*` values. No real film/configuration
was selected or enabled by implementation; the examples are not production data.

`lib/site/public.ts` adds only the canonical same-origin adaptive master URL to
the exact selected **published, active uploaded** Video DTO. Previews/drafts,
YouTube/None, Fashion, unrelated films and arbitrary CMS URLs cannot opt in.
Index/detail playback uses that URL only when native
`canPlayType("application/vnd.apple.mpegurl")` reports `maybe`/`probably`.
Unsupported browsers keep the original MP4. Native fatal media errors switch
once to the canonical original, preserving saved position and paused/playing
intent, without consuming original recovery's automatic retry. No autoplay or
HLS retry loop is added. SSR retains original metadata playback until hydration;
the browser may have started the original's authorized metadata request.

## Receipt, storage and per-child authorization

Only private bucket **`arnaudbelec-staging`** is read, at:

```text
adaptive/<mediaId>/<generation>/receipt.json
adaptive/<mediaId>/<generation>/<asset.path>
```

The existing server-only Arnaud R2 identity must be authorized to read that
prefix before any separately approved production pilot. No credential, policy,
binding or upload permission was created, inspected or expanded here.

The shared offline generator's exact receipt contract:

```json
{
  "version": 1,
  "site": "arnaudbelec",
  "videoId": "EXACT_VIDEO_UUID",
  "mediaId": "EXACT_MEDIA_UUID",
  "generation": "EXACT_GENERATION_UUID",
  "sourceSha256": "64-lowercase-hex",
  "sourceBytes": 1234,
  "profile": "film",
  "assets": [
    { "path": "master.m3u8", "size": 123, "contentType": "application/vnd.apple.mpegurl", "sha256": "64-lowercase-hex" }
  ]
}
```

This abbreviated schema example is **not a valid complete bundle**. Assets must
include `master.m3u8`, `poster.jpg`, and 2–8 `v<digits>/` renditions, each with
`index.m3u8`, `init.mp4` and contiguous `segment-000000.m4s` onwards. Variant IDs
have 1–5 digits. MIME: playlists `application/vnd.apple.mpegurl`, MP4/M4S
`video/mp4`, poster `image/jpeg`. Every asset has its full-byte lowercase SHA-256
and positive integer byte count. Duplicates, extra schema fields and other
paths are denied.

The Node route is:
`/api/video/<videoId>/adaptive/<generation>/<asset.path>`.
`GET` **and `HEAD`**, including direct child/range requests, always:

1. Require enabled exact config and an allowlisted asset path.
2. Read the current published **main** Video through public Payload access,
   checking exact Video/film IDs and active upload source (including legacy
   blank source). No admin cookie can authorize a private preview/draft.
3. Independently require the existing **anonymous Media access** check and
   `verified: true`. Only then perform a narrow server-only read of the protected
   Media SHA-256/size/MIME. That metadata read uses `overrideAccess: true`
   solely because public DTOs intentionally hide checksums; it never substitutes
   for either public gate or signs/reads an original.
4. Read/hash the complete receipt against the trusted config pin; compare all
   exact IDs, `profile: film`, and source hash/size to the immutable verified CMS
   original identity. Original masters are not re-downloaded or rehashed per
   segment.
5. Read/hash the **whole selected asset**, checking exact size/MIME/hash before
   returning any bytes, even for HEAD and Range. No hash metadata/ETag shortcut.
   `HEAD` therefore incurs a complete bounded asset read too.

Manifests permit only the shared encoder's self-contained VOD format:
`#EXTM3U`, version 7, independent master stream entries with H.264/optional AAC,
relative listed rendition paths, VOD variant headers, one `init.mp4` map and
contiguous listed segments. Remote/absolute/traversal/query/variable/key,
subtitle and other URI-bearing or unknown extensions deny, even with a freshly
pinned receipt. The route does not expose receipt.json, original paths or R2
URLs, and never redirects.

Bounds: receipt 1 MiB, playlist 256 KiB, init 2 MiB, segment 16 MiB, poster 4 MiB,
4096 assets, 8 GiB total derived bytes and 8 GiB source bytes. SDK reads use
the request cancellation signal plus a 15-second read/verification deadline
and no automatic SDK retries. Existing CMS query/pool limits still apply.
Single byte/suffix ranges return 206 after full verification; invalid/multiple
ranges return 416. Conditional headers do not bypass verification.

Successes and denials are `private, no-store`, with MIME sniffing disabled and
same-origin resource policy; there is no CORS grant, public-bucket binding or
shared-service publication reference. Missing/changed/unavailable/private data
fails closed with an empty 404. Every request reads current authorization and
receipt afresh: no cross-request grant/receipt cache. Unpublish or source switch
denies the next child request; already delivered/in-flight bytes cannot be
recalled. Original fallback still has the existing bounded capability lifetime.

Disabling the flag immediately denies new adaptive requests; already-open
players then fall back to existing original playback. Originals, derivatives
and recovery remain intact. No cleanup or deletion is part of rollback.

## Generator → route integration, entirely offline

```sh
npm run originals:verify-adaptive -- \
  --bundle /local/output/adaptive/MEDIA_UUID/GENERATION_UUID \
  --file /local/synthetic.mp4 \
  --receipt-sha256 REVIEWED_64_LOWERCASE_HEX
```

This command defaults to help, accepts no credentials, loads no `.env`, starts
no HTTP server and makes no DB/R2/HTTP call or write. It hashes/probes the real
local synthetic source, validates the externally supplied receipt digest, then
uses the **same `createAdaptiveHandler` and `readCurrentAdaptiveSource`** as the
real Next route, with local files and a mock CMS. It requests every asset with
GET/HEAD, removes the mock current published reference and requires every child
to return 404 **without another object read**. Local symlink escapes deny.

Integration APIs for shared infrastructure:
`parseAdaptiveReceipt(bytes, config, {sha256, bytes})`,
`validateAdaptivePlaylist(relativePath, bytes, receipt)`, and
`createAdaptiveHandler({env, getSource, read})(Request, {videoId, generation, asset})`
in `lib/media/adaptive-delivery.ts`. `read(key, signal)` returns
`{size, contentType, body: AsyncIterable<Uint8Array>, cancel?}`; `getSource`
must perform live current-project/anonymous-Media checks, not trust the receipt.
The source adapter and actual route wrapper are separately regression-tested.

The supplied shared-generator 352×198 H.264/AAC synthetic fixture passed:
8 assets, 16 GET/HEAD checks and 16 post-withdrawal denials. No fixture temporary
path/digest is hardcoded in source. This is real encoder/route interoperability,
**not a claim of native Safari/iOS decoding or live CMS/R2 acceptance**.

## Local-only review command

The native Video editor now also offers a strictly
[metadata-only candidate review](cms-workspace.md#metadata-only-adaptive-candidate-review)
and private export of the exact input schema below. This does not scan a master,
prove codecs or authorize processing. The separately approved infrastructure
operator can load the [app-owned trusted live reader](arnaud-publication-bridge.md);
that reader rechecks current anonymous publication/Media and protected revision/
original identity rather than trusting a saved browser export. Real film remains
expressly deferred.

```sh
npm run originals:review-adaptive
npm run originals:review-adaptive -- \
  --snapshot /private/review/snapshot.json \
  --file /local/retained-master.mp4
```

Default/help reads no files. The explicit command reads one bounded local JSON
snapshot and, only after its preliminary checks pass, hashes/probes a local MP4
with the existing descriptor-bound `localOriginal` adapter. It loads no `.env`,
accepts no credentials, makes no DB/R2/HTTP calls, encodes/copies nothing and
writes no files. It does not download an unavailable master.

The operator must obtain/review the minimal projection below in a **separately
authorized read-only step**, from a published-main read (`draft: false`), not a
draft, autosave, version, private preview, featured/order list or body reference.
This command does not obtain or attest that snapshot. Use actual UUIDs/immutable
CMS values, not the synthetic example. Keep snapshots/reports private and out
of Git, e.g. under ignored `.local/`; reports contain private keys and hashes,
though never credentials or local filesystem identity.

```json
{
  "version": 1,
  "site": "arnaudbelec",
  "selectedVideoId": "12345678-1234-4234-8234-123456789abc",
  "selectedFilmMediaId": "22345678-1234-4234-8234-123456789abc",
  "snapshot": {
    "readMode": "published-main",
    "capturedAt": "2026-12-12T12:00:00.000Z",
    "cmsEnabled": true,
    "siteExpansionEnabled": true,
    "bucket": "arnaudbelec-staging",
    "video": {
      "id": "12345678-1234-4234-8234-123456789abc",
      "_status": "published",
      "videoSource": "upload",
      "film": "22345678-1234-4234-8234-123456789abc",
      "editRevision": 3
    },
    "media": {
      "id": "22345678-1234-4234-8234-123456789abc",
      "filename": "22345678-1234-4234-8234-123456789abc.mp4",
      "mimeType": "video/mp4",
      "filesize": 7834547136,
      "verified": true,
      "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "prefix": "journal-native",
      "_objectKey": "large-originals/22345678-1234-4234-8234-123456789abc",
      "uploadIdentity": "22345678-1234-4234-8234-123456789abc"
    }
  }
}
```

Contract:

- Exact schema, canonical v4 UUIDs, valid scalars and no extra fields: raw CMS
  exports, secrets, playback URLs, arbitrary keys and relationships are rejected.
- Snapshot no older than **15 minutes**, never future-dated, with CMS/expansion
  enabled, a published project, and the exact selected **active primary** uploaded
  Media ID. `videoSource: null` preserves legacy uploaded-film behavior.
- Media must be verified H.264/AAC MP4 with a saved full SHA-256. The local
  complete byte count/hash must match; name/size alone, ETag and sample hashes
  are insufficient. Existing descriptor/change guards and the 8 GiB ceiling
  apply. Large master basenames need not match CMS's UUID filename.
- Source identity is derived only from the installed immutable layout:
  `journal-native/<upload-UUID>/<filename>` for native uploads, or
  `journal-native/large-originals/<Media-UUID>/<same-UUID>.mp4` for operator imports.
  `_objectKey` and `uploadIdentity` must agree with that layout. No caller-supplied
  full key, foreign bucket, traversal, signed query or direct URL is accepted.
- Conservative processor preflight: at most 1800 seconds, 4096 pixels per
  coded side and 8,847,360 coded pixels. This is not a complete SAR/rotation/HDR,
  frame-rate, colour, subtitle or resource admission check; trusted processing
  must probe those independently.
- Success means only `eligibleForDerivativeReview: true`.
  **`runtimeEnabled` and `publicationAuthorized` are always false**; all required
  gates remain. Output includes the existing original fallback, not an adaptive
  playback URL or a claim that an HLS derivative exists. Freshness and an edited
  JSON assertion never prove live permission.
- Exit `0`: review eligible/help; `2`: well-formed evidence denied; `1`:
  invalid arguments/schema, changed/unreadable input or failed original probe.
  Failures do not echo raw JSON, paths, probe output or credentials.

## Reusing shared encoding without moving originals

Source inspected read-only: `../dextery-infrastructure/video/media.mjs` exports
`inspectVideo`, `variantsFor`, `outputBudgetBytes`, `checkScratchSpace` and
`transcode`. The existing `film` profile preserves optional audio as AAC, aspect
and rotation/SAR-corrected square pixels, native spatial resolution plus smaller
aligned fMP4 HLS renditions, without upscaling. This is lossy H.264/AAC derivation,
not replacement or modification of the master.

The durable service currently derives `videos/<id>/original` from its own job
identity. It has no authorized Arnaud-existing-object import contract. Do not
fake a service upload, copy a master to satisfy that layout, register a ready
film using client assertions or repurpose Anya's account.

The shared repository now owns a default-disabled existing-source operator
adapter at `video/scripts/arnaud-existing-source.mjs`; read its
`video/arnaud-existing-source.md` and this app's
[trusted reader contract](arnaud-publication-bridge.md). It pins source HEAD/ETag
before/after, conditionally streams the exact approved existing private key to
bounded scratch, checks complete trusted size/SHA-256, then uses the existing
`film` encoder and a new private immutable generation. Actual supported
credential scope still needs separate review; code-level prefix guards do not
make a bucket-wide credential prefix-scoped. This avoids a persistent second R2
master/provider, not temporary scratch or resource admission. No real source,
download, encode, output upload or publication is authorized or performed by
the CMS review or bridge work.

Before processing, record actor/rights, exact project/Media ID, immutable source
identity/hash, fresh publication evidence, approved encoder revision/profile,
display geometry, audio/captions/colour requirements, complete rendition/scratch
budget, lease/fence and execution location. Keep output private under a new
immutable generation, bind lineage to that source, verify every generated
asset's bytes/hash and self-contained HLS graph, and retain originals/recovery.
Interrupted or uncertain output writes need reconciliation, never overwrite or
automatic deletion. The shared low-scratch/Sandbox experiment is not Arnaud
admission or permission to start paid work.

## Gates before a production playback pilot

1. Owner selects one exact already-published uploaded primary and approves
   scoped source reads/processing/private output storage and restore evidence.
2. Review the installed shared existing-source adapter, app-owned live reader,
   trusted immutable derivative receipt and operator timeout/policy configuration.
   These are implemented locally, not accepted on a real source. No new provider
   or master migration.
3. Rehearse the implemented exact-selection/native route against approved
   private derivatives and real CMS publication, including every direct child,
   modified/oversized bytes, dependency failures and source/publication changes.
4. Physical native Safari/iOS acceptance must check audio/aspect, seek, range,
   autoplay policy, long pause, fatal HLS failure and original fallback. Browsers
   without native support must retain working original playback. MSE/HLS.js
   support is intentionally absent.
5. Real Safari/iOS/desktop acceptance and a rollback drill precede separately
   authorized configuration, deployment and one-film enablement. No copy,
   publication, schema, credentials, deployment or push is authorized here.

## Local verification

`npm run test:media` includes pure deny/allow cases and an offline generated
H.264/AAC MP4 through the real streamed hashing/ffprobe adapter and CLI. The
media-tools case explicitly skips if FFmpeg/ffprobe are unavailable. A >5 GiB
identity case is simulated, not a large-file transfer/benchmark.

`npm run test:adaptive` adds synthetic receipt/asset/URL/hash/boundary/range and
current-publication gate tests plus an in-process Happy DOM fixture of the
actual native adapter. Happy DOM's media transport is simulated.

Local checks passed: 26 adaptive/review tests, 24 existing public playback/
publication regressions, the CMS and Media usage checks, lint and TypeScript.
The isolated Payload/PGlite rehearsal verified the actual metadata reads for
a published legacy upload while a private draft selects YouTube. Publishing the
switch withdrew adaptive authorization even after restoring the upload privately. A
Webpack production build also passed in an isolated source-only copy, with all
`.env` files excluded, an allowlisted synthetic environment, CMS/expansion/pilot
disabled and Node network/fetch calls blocked. It emitted a compiler warning
banner without further warning detail. `npm run test:cms:disabled` passed all
27 loopback checks on that build, including empty, non-cacheable 404s for both
GET and HEAD on a valid adaptive route without database initialization. No
production configuration/service read was needed. This disabled build is not
enabled CMS/R2 or real-device acceptance.

The existing original-recovery browser fixture remains
`npm run test:media:browser` (requires an externally available Playwright
installation); its media transport is mocked. Neither fixture establishes real
native HLS playback or live CMS/R2 acceptance. Physical mobile/Safari and
production playback remain untested.
