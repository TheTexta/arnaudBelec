# App-owned existing-source publication reader

**Local source only, 2026-12-12. Real film expressly deferred.** This trusted
server-only bridge is for the separately approved shared infrastructure
existing-source operator. It is not an HTTP endpoint, browser entry point, media
reader, encoding command or grant of processing/publication permission.

Entry point: `scripts/cms/arnaud-publication-bridge.ts`. It exports exactly the
operator methods:

- `readCurrentPublication({ videoId, mediaId, signal? })`: exact
  `originals:review-adaptive` **input** schema, or `null`.
- `parseAdaptiveReceipt`, `validateAdaptivePlaylist`: direct real exports from
  `lib/media/adaptive-delivery.ts`, not permissive replacements.
- `close()`: optional teardown of only the lazily initialized operator CMS pool.

Import constructs no database/client and loads no `.env`. Disabled, malformed or
already-aborted reads never initialize CMS. On an enabled call it lazily invokes
the existing `getCms()` and the actual app config/flags. Do not import this operator
entry point into public/client modules. Its private output belongs outside Git.

## Current permission, not a saved export

`lib/media/publication-authority.ts` implements the exact compatible reader
contract from the shared `video/scripts/arnaud-existing-source.mjs`; it does not
import that processing/storage script into this app. Each call:

1. Requires the actual CMS **and** expansion flags, exact canonical v4 IDs and a
   non-aborted signal.
2. Reads the current main Video with `draft:false`, `depth:0`, `user:null` and
   `overrideAccess:false`. It must be published and have that exact active primary
   upload; blank legacy source is preserved. No draft/version/preview/admin cookie
   or featured/order/body relationship can grant eligibility.
3. Independently reads the Media with the same explicit anonymous/public options;
   it must exist and be verified.
4. Only after **both public gates**, narrowly reads the private project revision
   and private original metadata with `overrideAccess:true`, `user:null`,
   `draft:false`, `depth:0`. Hidden installed `_objectKey` is explicitly projected.
5. Re-reads the anonymous main Video after metadata, then the protected revision,
   rejecting any source/publication/revision change and rechecking enabled flags.
   The snapshot timestamp is created only after these reads, within this call.
6. Applies the real strict snapshot/layout/hash/size/MP4 checks and returns only
   that minimal schema, otherwise `null`. No raw exception/private key is logged.

`videos.editRevision` has administrator-only field access, so an anonymous
projection cannot verify it. The two protected Video queries select **only**
`editRevision` after both public gates; it is never made publicly readable.
The result exactly matches the operator schema. The shared
operator independently compares it to the reviewed approval before source reads,
processing and each private output write.

There are six bounded depth-zero metadata queries, no cross-request grant cache,
R2 HEAD/GET/signing, original byte read, encode, write, import or publication.
Dependencies, malformed evidence and cancellation return no authority. A
15-second per-invocation deadline bounds waiting for query results; each awaited
query is raced against cancellation. **This does not cancel an already-running
Postgres query.** Existing pool connection acquisition is bounded at five seconds.

Before any separately approved live operator invocation, configure and verify
driver/server query deadlines on its approved **operator-only connection**
(`ARNAUD_CMS_DATABASE_URL`, retaining verified TLS and restricted Arnaud schema
access). The installed `pg` connection-string parser accepts
`statement_timeout=10000&query_timeout=12000`; have the operator verify that its
gateway accepts these settings before use. Do not silently modify a shared role,
gateway, app deployment or production connection string to satisfy this gate.
The bridge does not require a Supabase admin token or service-role key.

## Loading the TypeScript module on the approved host

Use the app's existing Node/locked dependencies and existing `tsx`; install
nothing. Run **from the Arnaud app root** so its TypeScript configuration resolves
consistently. The entry point uses relative imports and the real app config.
No command loads `.env`; an approved operator must supply only the separately
reviewed app database, `PAYLOAD_SECRET`, exact origin and CMS/expansion flags.
Keep journal/browser uploads off for this operator process; it needs no app R2
credential. Storage credentials for the infrastructure adapter remain its
separate source/output identities, not a bridge capability.

Inert, no-environment import rehearsal:

```sh
env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" \
  NODE_OPTIONS="--import=./scripts/cms/offline-network.mjs" \
  node --import ./node_modules/tsx/dist/loader.mjs --input-type=module -e \
  'const bridge = await import("./scripts/cms/arnaud-publication-bridge.ts"); console.log(Object.keys(bridge).sort()); await bridge.close();'
```

For a **future separately authorized** run, independently review/pin all exact
bridge bytes with `shasum -a 256 scripts/cms/arnaud-publication-bridge.ts`, as well
as its trusted transitive app dependencies and the infrastructure encoder
fingerprint. Supply the absolute `.ts` path directly as `--bridge`; the existing
tsx loader handles it:

```sh
# Documentation only: not authorization to run on a real source.
node --import /absolute/arnaudBelec/node_modules/tsx/dist/loader.mjs \
  /absolute/dextery-infrastructure/video/scripts/arnaud-existing-source.mjs \
  --approval /private/review/approval.json \
  --approval-sha256 REVIEWED_APPROVAL_SHA256 \
  --bridge /absolute/arnaudBelec/scripts/cms/arnaud-publication-bridge.ts \
  --bridge-sha256 REVIEWED_BRIDGE_SHA256 \
  --work-root /private/approved-single-host-work-root
```

Read the shared repository's `video/arnaud-existing-source.md` first. A bridge pin
does not sandbox executable code or pin all transitive dependencies. Maintain
reviewed checkout/lockfile/host integrity, one operator host/fence, private paths
and separate approval of rights, source reads, compute and output writes.
Neither browser evidence nor this live reader approves those operations.

## Synthetic verification and remaining gates

`npm run test:adaptive:bridge` checks exact anonymous/protected query boundaries,
real validator exports, timestamps, disabled/default behavior, source/layout
denials, revision/publication changes, cancellation and inert real bridge import.
`npm run test:cms` additionally exercises the reader against actual Payload with
an isolated PGlite schema and synthetic native/imported metadata: published
uploaded evidence survives a private YouTube draft and denies after unpublish.
The existing adaptive-handler/receipt tests remain unchanged.

Optional cross-repository **read-only contract** verification uses the reviewed
installed adapter without encoding or storage access:

```sh
ARNAUD_INFRA_ADAPTER=/absolute/dextery-infrastructure/video/scripts/arnaud-existing-source.mjs \
  npm run test:adaptive:bridge
```

This passes app-reader synthetic evidence through the actual infrastructure
approval/schema validator and checks that processing stays denied without its
explicit enablement. The default test run explicitly skips this optional check
when the local adapter path is not supplied; it never installs dependencies.

No live database, R2 object/master, real account, source download, processing,
private output upload, Safari/iOS decoding, production environment, configuration,
deployment or cleanup was exercised or approved. Host timeout/TLS and scoped
policy acceptance, fresh exact-selection/source/restore evidence, real device
fallback, and all [pilot gates](adaptive-playback-pilot.md) remain required.
