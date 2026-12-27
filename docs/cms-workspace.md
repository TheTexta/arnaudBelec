# Payload workspace integration, 2026-12-12

> Historical integration notes. See [Custom CMS](custom-cms.md) for the
> replacement editor, routes and verification procedure.

The team tested locally. It did not deploy, migrate memberships, read
production data, select or process a film, or enable playback.

## Authoring

`/cms` uses the supplied `lib/shared-cms/` Red Hat Text/Display fonts, workspace,
controls, notices, photograph gallery and theme helpers from release 1.3.0. The Payload layout
places `WorkspaceFooter` after the native editor, with a link to Dexter Young's
portfolio in a new tab. Host adapters
use supported Payload `header`, `beforeDashboard`, UI fields and array
`RowLabel` customizations. Native navigation, Lexical, draft/autosave, version
history, preview, Publish/Unpublish, stale-write protection and permissions remain.
The public site, CMS-disabled `/admin` and public-style private previews retain
their own fonts and appearance.

### Compact Figma masthead

The shared workspace owns the full-width rule, ticks, 16px text inset,
32px desktop / 60px mobile bar and centered, label-width active navigation.
References: Infrastructure `QccgILPVCw0Uofge2n2i3e`, nodes `117:645`,
`133:1005`, `133:1129` and `117:708` (read-only inspection).
**Account** opens the tray containing **View site**, the host **Appearance**
selector and **Sign out** through the existing `/cms/logout` route.
The selector uses the shared `.cms-theme` styling but still updates
Payload's provider/cookie; the shared default appearance selector remains disabled
to avoid competing controls. Native Payload account/logout controls, editor headings,
document controls and publishing flows remain in the native shell.
Photographs, Journal and Media use the active tab for the visible list title.
The collection index suppresses the repeated breadcrumb label while retaining
the dashboard link and all document-level breadcrumbs.

The host no longer overrides masthead padding with Payload gutters. Do not add
that override back: the compact masthead inset is independent of document gutters.
Synthetic browser checks open Account before changing appearance and cover 320,
390 and 1280px without contacting services or selecting a real film.

Host verification for this compact-masthead change: lint, nonincremental typecheck
and `git diff --check` passed. The workspace browser fixture passed all six
width/theme combinations with zero external requests, including Account,
appearance, the existing sign-out destination, 16px inset, active navigation,
private metadata review and denial/recovery states. Light/dark captures were
inspected. The native Payload fixture also passed sign-in, Account, theme changes
across reload and Media navigation. Its header measured 32px at 1280px and 60px
at 390px and 320px, with 16px text insets and a full-width rule at each size.

### Existing authoring workflows

- **Site settings → Published photograph** uses the shared contact sheet.
  The authenticated picker returns dimensions with each published preview;
  selection and clearing still update the native Payload field.
- Project **cover** precedes writing and is a separate verified image, not a
  primary film. The project list includes its cover column.
- Videos distinguish uploaded Media, YouTube URL/ID and no primary player.
  Switching sources retains the inactive original; no download/import is implied.
- **Site settings → Video page** owns featured/manual order. Drag native rows;
  position labels show the sequence. Featured appears once, ordered selections
  follow, then remaining published Videos. Removing an order row does not unpublish
  a project. Publish settings separately from the Video itself.
- Gallery and garment frame selections retain their native ordered relationships.
- **Media → Used in** retains on-demand current/draft/history coverage and public
  visibility checks, now with shared status/actions. Uploading alone does not make
  a file public. Incomplete checks are not proof of no use or deletion permission.
- Appearance uses Payload's provider/cookie for native editors/drawers/versions.
  Workspace Light/Dark choices also use the shared preference helper; remembered
  shared manual preferences seed the provider on entry. Existing native manual
  preferences are retained when there is no shared manual preference. System
  continues to follow the live OS preference. Native account-picker changes also
  update the shared preference, avoiding an older workspace override on re-entry.

No persisted fields, schema, migration, sort semantics, storage path or publication
rules change. UI fields are schema-free; `payload-types.ts` remains unchanged.

## Metadata-only adaptive candidate review

Open a saved Video and choose **Review published film metadata**. This calls
`GET /api/cms/videos/:id/adaptive-review`; no review runs on mount. The endpoint
checks the authenticated CMS user and existing CMS/expansion flags before reading.
It reads only `draft:false`, depth-zero published-main selection and that exact
active primary's private metadata. YouTube, None, draft-only, unverified, non-MP4,
oversized and invalid/foreign source layouts deny. Legacy blank uploaded source is
preserved.

An accepted candidate can download the **exact input schema**, not the eligibility
report, documented in `adaptive-playback-pilot.md`. This includes private storage
identity and full-byte checksum, never credentials or a signed playback URL.
Keep evidence out of Git; it expires after 15 minutes. The sequential metadata
queries are not a transaction snapshot or current operator authorization.

`eligibleForMetadataReview` is the only candidate claim.
`eligibleForDerivativeReview`, `runtimeEnabled` and `publicationAuthorized` are
always false. No HEAD/GET/signing of a master, full-byte verification, codec probe,
encode, R2 mutation, playback setting or processing job occurs here. Obtain
separate owner approval and use the [trusted live reader](arnaud-publication-bridge.md)
for the shared operator; the browser export cannot replace its current public
checks. All original fallback, restore and real-device gates remain.

## Server-only access rollout

`CMS_ACCESS_MODE` is never a public environment variable:

| Value | Decision |
| --- | --- |
| unset / `legacy` | Existing `SUPABASE_ADMIN_USER_IDS`; no membership RPC |
| `shadow` | RPC comparison, but legacy still grants/denies |
| `shared` | Only an error-free boolean `true` from the user's membership RPC grants |
| any other value | Deny |

`lib/cms/project-access.ts` invokes the supplied
`projectAccess("arnaud", mode, legacy, lookup)`. Auth must first verify the token
with `getUser`. The lookup uses the anon/publishable application key with that
token's `Authorization` header and
`.rpc("cms_has_access", { p_project: "arnaud" })`; it never uses the service role,
caller-chosen project or an identity-table row as a grant.

The same decision gates session login/me/refresh, Payload's Supabase strategy,
and `authorizeAdmin` for legacy photograph/upload routes. Shared Payload grants
are attached to the server-local authenticated user object, not serializable
client attributes; plain/replayed local-API user objects cannot bypass them.
All existing collection hooks/access rules still run. Anonymous published access
is unchanged. Cookie writes still require the exact origin; explicit invalid
bearers do not fall back to cookies.

Missing RPC/schema/grants, transport errors and nonboolean results deny in shared
mode. Shadow keeps legacy and emits only a project-level unavailable/mismatch
message, without identities, credentials or raw errors.

**Rollout gate:** leave the example at `legacy` (or separately approve shadow).
No shared SQL, membership, grant or live environment was inspected/applied here.
Before separately enabling shared, verify the installed RPC/RLS contract,
Arnaud-only membership, allow/deny/error/revocation cases, real authentication,
and all administration workflows. Shared identity must never imply access to
other sites. Revert the mode to legacy to restore existing allowlist decisions;
keep that allowlist configured for rollback. No objects or identities are deleted.

## Reproducible local checks

Use a clean environment without service secrets or `.env.local`. This checkout
has no real environment file. Node validation can preload
`scripts/cms/offline-network.mjs` to refuse non-loopback Node network access.
PGlite fixtures are in-memory and only listen on loopback.

```sh
env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" \
  NODE_OPTIONS="--import=./scripts/cms/offline-network.mjs" npm run test:cms
```

Relevant scripts: `lint`, `typecheck`, `test:admin`, `test:media-usage`,
`test:adaptive`, `test:adaptive:bridge`, CMS-disabled Webpack `build`, then
`test:cms:disabled`. The browser fixture needs an **already installed** Playwright
module; nothing installs/downloads it:

```sh
env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" \
  PLAYWRIGHT_MODULE=/absolute/existing/playwright/index.mjs \
  NODE_OPTIONS="--import=./scripts/cms/offline-network.mjs" \
  npm run test:cms:workspace
```

This runs the actual shared/workspace/source/review/usage components at 320, 390 and
1280 pixels in Light/Dark, with synthetic Payload contexts and metadata responses.
It checks on-demand review, navigation, private evidence download, denial/error
cleanup, keyboard focus and overflow, blocking external page requests. Optional
`CMS_WORKSPACE_SHOTS=.local/workspace-shots` retains ignored captures.

For the **native Payload shell**, start the synthetic fixture in one clean
terminal, then use a second terminal in the same checkout for the browser:

```sh
env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" \
  node --import ./scripts/cms/offline-network.mjs --import tsx scripts/cms/site-expansion-fixture.ts
# After Next is ready on loopback port 3111:
env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" \
  PLAYWRIGHT_MODULE=/absolute/existing/playwright/index.mjs \
  node --import ./scripts/cms/offline-network.mjs scripts/cms/verify-native-workspace.mjs
```

Stop the fixture with Ctrl-C. Chromium passed synthetic sign-in, the native
dashboard and Media list, Light after reload, Dark and System following an OS
change at 1280/390/320px. The appearance selector waits for Payload's theme
provider to initialize. These checks use local identities and an in-memory
database; real Supabase/R2 policy, native HLS decoding, mobile hardware and
real-film acceptance remain separate.

**Fileless Media PATCH follow-up:** diagnostic attempt one still stalled in
PGlite with three connections. Attempt two passed the actual native endpoint on
a fresh disposable PostgreSQL 17 tmpfs database, published only to loopback, with
a three-connection pool and the real storage plugin enabled using synthetic
credentials. No image was pulled; Auth/RPC responses were mocked and the storage
SDK made **zero calls**. Existing single-connection restricted-role tests were
retained without increasing their connection budget.

The focused legacy/shared subtests in
`lib/cms/site-expansion-lifecycle.test.ts` verify successful alt/caption edits;
unchanged ID, filename, MIME, byte count, dimensions, verification, full checksum,
prefix, object key, upload identity and creation time despite forged PATCH fields;
and 403 with no row change after legacy allowlist or shared membership revocation.
Shared revocation is checked while the legacy allowlist still contains the user.
Anonymous PATCH also denies. Media has no `title` field: unknown title input is
ignored, and its filename/display title cannot be renamed this way. The retained
synthetic PNG bytes/hash are unchanged; no real original is involved.

This optional regression requires an explicitly created **empty disposable**
PG17 database named `arnaud_media_patch_fixture` on a loopback port. It accepts
only a numeric port, refuses a non-PG17/existing CMS schema, and never consumes an
application connection string. Use a fresh database each time, with no real
environment or credentials:

```sh
env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" NODE_ENV=test \
  ARNAUD_MEDIA_PATCH_PG_PORT=DISPOSABLE_LOOPBACK_PORT \
  NODE_OPTIONS="--import=./scripts/cms/offline-network.mjs" \
  ./node_modules/.bin/tsx --test lib/cms/site-expansion-lifecycle.test.ts
```

Without that explicit port, ordinary PGlite lifecycle checks still run and this
PATCH subtest explicitly skips its nested cross-connection transaction case.
The earlier PGlite stall is not reproduced on PG17; actual native browser editing
and live storage/policy acceptance remain unverified. No application logic,
permissions, bridge, vendored code or production configuration was changed for
this diagnostic.
