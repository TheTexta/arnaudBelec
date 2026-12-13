# Inspecting and deleting unused Media

> Historical review and gated acceptance plan. The [custom CMS](custom-cms.md)
> supports inspection, not permanent file removal. Do not activate the old workflow.

**Inspection only, 2026-12-13.** File deletion remains disabled pending separate
storage acceptance. This is distinct from [post deletion](native-payload-journal.md#permanent-post-deletion)
and the existing read-only [usage/visibility summary](media-usage.md).

## Where to inspect uploads

Native **Media** (`/cms/collections/media`) lists every registered editor-managed
image, audio and video upload, including private/unreferenced originals and operator
imports. Native filters, file previews and metadata remain available. Open an item
for **Used in** and the separate **Unused-file deletion** review. Neither mounting
the list nor opening the deletion panel scans storage automatically.

The Media list also links to **Photographs** (`/cms/photographs`), the existing
managed Supabase/R2 photograph catalogue. Those originals are used by the public
photography archive even if no homepage selects them. Catalogue removal is not
unused-file cleanup; **no photograph/catalogue removal action is added**. Pending
unregistered uploads, legacy storage orphans and objects without a Media record
remain operator inspection/reconciliation cases, not files this panel claims to
inventory or delete.

## Deliberately supported and blocked cases

The guarded path supports only a current native **image/audio original**:

- `verified=true`, a valid stored SHA-256, matching streamed storage checksum and
  byte count, and at most the native 100 MiB size limit.
- Exact private `arnaudbelec-staging/journal-native/<UUID>/<filename>` ownership;
  native `uploadIdentity` must match the UUID object directory. No user-supplied
  bucket/key/collection can widen deletion.
- At least **seven hours old**. Installed Payload 3.92.1 signs PUTs for ten minutes
  and registration receipts for six hours; the delay also exceeds this app's
  five-minute request lifetime.
- No generated sizes are configured, no unexpected objects exist under the
  exact upload directory, and the complete directory/multipart inventory is
  available. Supported originals therefore have **zero generated derivatives**.
- Every content/history scope and actual Media relationship can be fully checked,
  with unrestricted native read/readVersions for the current Arnaud admin. Disabled,
  missing, denied, failed or time-limited scopes are blockers, not empty usage.

**Video/adaptive bundles, large operator imports, unfamiliar paths, configured
image derivatives and untracked extra objects are inspect-only. Their original
and derivative deletion is not implemented.** There is no complete runtime
lineage/job registry authorizing those bundles today; this feature must not infer
ownership from a prefix or delete an original while leaving unknown derivatives.
Registered import provenance also blocks deletion. Any active multipart upload,
configured native task or nonempty native job table blocks cleanup. External
processors must not be introduced without revisiting these gates and the lineage
model.

A public/private visibility result or the bounded 25-match Used in report is
**never** deletion authority. The deletion proof separately checks all fixed
native main/version/relationship tables, including disabled-but-retained schema,
raw Lexical JSON, filename links (including escaped ASCII and saved social
links), inactive film/homepage selections, and orphan/
null-parent versions. It also inspects every actual Media FK in `pg_constraint`.
Unknown/new or unguarded relationships block removal. Matching a filename in
unrelated text can conservatively block cleanup; the panel does not guess away
that ambiguity. Unsaved local selections cannot be discovered, but the durable
reservation prevents them later becoming saved uses of a removed original.

## Confirmation and transaction/storage boundary

1. **Check if this file can be deleted** issues an authenticated, private/no-store
   inspection. Eligible results identify the filename, one original, zero derived
   files and a five-minute HMAC-signed plan bound to this Media ID/current user,
   full native metadata fingerprint, R2 account endpoint and bucket fingerprint,
   checksum, size and ETag.
2. **Delete unused file permanently…** opens a labelled native Payload modal
   naming the file, irreversibility and exact scope. **Keep file**/Escape do not
   submit. The action is disabled while metadata is unsaved/saving. Errors appear
   inside the dialog and invalidate its confirmation.
3. The POST reauthenticates via the existing Supabase/native strategy and
   legacy/shadow/shared membership boundary, always requires the exact configured
   Origin (also for bearer requests), and requires explicit filename/plan
   confirmation. It performs a fresh complete proof and checksum/inventory read.
4. A short database transaction locks the exact native Media row `FOR UPDATE`,
   rechecks fingerprint, complete saved uses, jobs and native editor locks, and
   commits a durable `media_deletion_intents` reservation before storage writes.
   Another editor's or mixed/unclear lock blocks deletion; the current editor's
   exact Media/user lease is not mistaken for a content use.
5. Database triggers acquire `FOR SHARE` on referenced originals and reject any
   relationship insert/update once reserved. They cover actual main/version/
   gallery/settings/lock FKs, including inactive selections. Pasted URLs can
   bypass relationship columns, so content/history writes take a shared
   transaction lock and check deletion intents; reservation takes the matching
   exclusive lock before scanning. Identity guards prevent metadata
   edits and reusing deleted Media IDs/upload identities. No network request runs
   while the reservation/finalization transaction holds a row lock.
6. Storage receives **one exact-key conditional `DeleteObject` with the observed
   ETag**, never a prefix/bulk delete or multipart abort. SDK automatic retries are
   disabled. A subsequent Head must explicitly report an object-not-found 404
   (`NotFound` or `NoSuchKey`). Other failures,
   mismatches or uncertain results leave the Media metadata and reservation
   retained for reconciliation; the UI cannot authorize a blind retry.
7. Only after verified absence does the final short transaction recheck the
   reservation/fingerprint/saved uses, remove the exact Media metadata and its
   validated native editor lease, and mark the intent complete. The upload
   adapter's generic delete hook is deliberately not invoked: it would issue
   another, unguarded storage delete. A completed intent remains a tombstone.

Generic Media single/bulk DELETE (including a Local API access override) remains
denied, as do original replacement, cropping, duplication and forged verification
metadata. Existing Auth, public-read rules, project boundaries, photographs and
unrelated records are unchanged. This is not a database/R2 atomic transaction:
partial failure is explicitly a retained, non-retryable reconciliation state.
It is not forensic erasure, CDN/cache purge, downloaded-byte revocation or a purge
of backups/WAL. Already issued 60-second bearer capabilities expire normally.

## Local setup and release gates

Keep `ARNAUD_MEDIA_DELETION_ENABLED=false` until separately approved rollout.
Represented source prerequisite:
`20261212_130000_media_deletion_intents`, after the full installed native/category/
homepage schema. Run it only as the existing Arnaud owner/migrator after reviewing
an isolated rehearsal. It creates the durable journal, exact Media identity guard,
and guards for actual single-column Arnaud Media FKs. Browser/service roles are
explicitly denied journal access; the runtime gets only SELECT/INSERT/UPDATE, not
journal deletion. It adds no shared administrator grant or cross-project access.
The private operator `media_imports` table remains inaccessible to the
application. `arnaud_cms.media_has_import(uuid)` is the only provenance check:
an owner-executed Boolean for the specified native Media row. Install after the
large-originals migration. Do not grant the runtime direct journal access.
The migration is forward-only: removing guards while reservations/tombstones exist
would make recovery unsafe. Subsequent schema work must preserve guards; a new
unguarded relationship blocks cleanup until a reviewed migration guards it.

Default-off inspection explains the gate without storage I/O. When enabled,
complete schema/access/ownership/inventory evidence is mandatory. Do not enable it
on a partially migrated/category-only installation and infer missing sections are
unused. Keep storage permissions site/bucket scoped; do not widen R2 privileges
to make a failed review pass.

For a partial/uncertain operation, leave the flag off and retain the intent,
Media record, original metadata fingerprint and any remaining bytes. An operator
must independently establish the exact object outcome, unchanged scope and absence
of saved uses before proposing a specific recovery action. There is intentionally
no generic retry, “force delete”, intent-reset button or automatic orphan cleanup.
Never remove history or a reservation just to make the panel say eligible.

## Synthetic verification

```sh
NODE_ENV=test npx tsx --test --test-concurrency=1 lib/cms/media-deletion.test.ts components/cms/media-deletion.test.tsx
NODE_ENV=test node --import tsx scripts/cms/test-removal-postgres.ts
npm run check
npm run test:cms
```

The integration uses fresh memory-only PGlite, real native Payload endpoints,
the checked-in reservation migration and real SQL triggers. Auth and **all** S3
operations are synthetic mocks. It covers exact-origin/current membership,
disabled/no-I/O gates, main/draft/orphan history, missing/disabled/untrusted
coverage, active uploads/jobs, unknown derivatives, fresh signed plans,
metadata changes, own/foreign locks, native-save/inactive-settings rejection
after reservation, exact conditional deletion, unrelated-object preservation,
identity tombstones and a lost storage response without blind retry. DOM tests
exercise the actual controls with native-provider/primitive substitutes; they do
not claim real-browser focus/keyboard/mobile acceptance. Separately,
`npm run test:cms:workspace` exercised the installed Payload popup, buttons,
modal and keyboard focus trap at 320px and 1280px in light and dark themes.
Cancel, Escape, focus restoration, failure and confirmed submission passed for
both removal controls with synthetic contexts and API responses. The full
authenticated shell and nested drawers still require release acceptance.

The second command requires local Docker and cached `postgres:15-alpine`.
It uses a disposable database on a random loopback port with temporary
credentials. Native migrations, the restricted runtime role, newsletter retention,
foreign Journal locks, stale deletion during a concurrent edit, and both lock
orders for direct and pasted Media uses passed. Real provider acceptance and
production enablement require separate approval.

Local verification passed: lint/typecheck, 317 offline tests (two unrelated
disposable-PostgreSQL checks skipped), 11 focused Media-deletion/DOM checks, the
offline production build (Next emitted compilation warnings), and all 28 loopback
CMS-disabled HTTP checks. The build ran only with free disk above the approved
2.1 GiB floor; generated `.next` output created by this task was removed afterward.
