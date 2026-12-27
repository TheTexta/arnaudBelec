# Local checks and database reads

## Standard commands

| Command | What it checks |
| --- | --- |
| `npm run doctor` | Read-only Node support and all direct installed dependency versions against `package-lock.json`. No `.env`, providers or writes. |
| `npm run check` | Feature map, CMS hashes and browser imports, then ESLint with zero warnings and TypeScript. |
| `npm run lint:fix` | Runs ESLint and applies its automatic fixes. |
| `npm test`, `npm run test:unit` | All `*.test.mjs`, `*.test.ts`, `*.test.tsx` under `lib`, `components`, `scripts`, plus `scripts/validation/check-index-preview.mjs`. Tests run serially, including isolated PGlite integration tests. |
| `npm run test:coverage` | The same suite with Node's native coverage report for loaded repository code, excluding test files. No threshold is enforced. |
| `npm run build:offline` | Real production Webpack build with integrations disabled, no inherited service credentials, no Next `.env` loading and non-loopback Node I/O denied. |
| `npm run verify` | `check`, unit/integration tests, then the offline production build. |
| `npm run test:e2e` | Offline production build, HTTP rendering checks with CMS disabled, and headless Chromium checks of gallery colours, decoding and public Index navigation. |
| `npm run test:e2e:built` | The same HTTP and Chromium checks, reusing the preceding **offline** `.next` build. CI uses this after `verify`. |

The end-to-end commands require the Playwright headless shell:
`npm exec -- playwright install --only-shell chromium` (add `--with-deps` on
Linux if needed). A separate Chromium page runs the gallery renderer with
synthetic images and a controlled clock. It holds back each neighbour in turn
and checks the canvas in both motion modes. The route checks start with reduced
motion, testing Index opening,
keyboard previews for all five destinations with the CMS offline, Escape and
focus restoration, and keyboard navigation to Journal. They then enable
motion and verify the 750 ms Films transition from above. Browser
requests are restricted to the same ephemeral loopback server as the HTTP
checks. Signed-in CMS acceptance and other specialized checks remain separate.
Some media tests report skips
when optional local FFmpeg or separately supplied adapters are unavailable.
The disposable PostgreSQL-17 PATCH rehearsal is intentionally not enabled by
`npm test`; it needs its separately documented, fresh local database.

The offline runner constructs an allowlisted child environment and preloads a
process-local override of `@next/env.loadEnvConfig` before Next starts, preventing
ignored `.env.local` files from restoring production credentials. Its Node network
guard allows loopback only. This is a validation safeguard, not an OS sandbox:
dependencies, tests and any subprocesses still need review.

`build:offline` writes the normal `.next` output and Next-generated local files;
it is not a read-only command. Do not run it beside a dev server/build in the same
checkout, or on a disk-constrained machine until space has been coordinated.
The ordinary `npm run build` remains the deployment build and may use configured
services. No validation command runs imports, production migrations or deployment.
GitHub Actions installs locked dependencies, runs `doctor` and `verify`, then
installs the locked Playwright version's Chromium headless shell and runs the
already-built HTTP and browser suite without repository secrets.

## Public CMS cache policy

`lib/site/public.ts` and `lib/blog/public.ts` use React `cache` to share
public CMS queries within one server render. Equivalent lists of project IDs
produce the same cache key. Anonymous queries return only published work.

Every render tries the database first. On a known connection error, a warm
process can reuse only the published intro text. Each process keeps its own
copy for less than five minutes from the start of the successful read.
Missing, unpublished or denied settings clear that copy. Never reuse media,
contact links, publication state, references or playback decisions on failure.

Public pages remain `force-dynamic`; settings/detail reads shared by layouts,
metadata and pages use the same request cache. Admin/private reads, preview drafts,
CMS client initialization, media routes and publication-authority reads have no
new cache. Media still checks live references on each new request and fails closed
if that check fails; the existing short-lived delivery redirects are unchanged.
Request memoization is not authorization and cannot retract bytes already delivered.

## PgBouncer idle-error investigation

Vercel grouped nine `client_idle_timeout` events over seven days. The logs
do not show whether visitors saw errors.
The repository gateway sets `client_idle_timeout = 300` and keeps its existing
six-backend budget. Local source inspection shows:

- `pg-pool` already defaults to ten-second idle eviction, but uses JavaScript
  timers; a frozen serverless event loop cannot guarantee they run before 300s.
- The retired adapter held a startup probe. The [custom CMS](custom-cms.md)
  initializes `pg` lazily in `lib/cms/database.ts` without a startup query.
- `pg-pool` removes a disconnected idle client and then emits a pool `error`.
  With no listener, Node throws despite that client not serving an active request.

`lib/cms/pool.ts` makes the existing three-client budget/ten-second idle timeout
explicit, keeps no minimum idle clients, and adds a 240-second maximum lifetime.
Lifetime retirement is deferred until release for busy clients. The pool error
listener handles background pool errors: expected `08P01/client_idle_timeout`
becomes a warning; unexpected idle errors remain errors. Logs include only a
bounded error code, not connection strings, query text or raw error diagnostics.
Active query/transaction failures still reject normally and are never retried.

Lifetime limits do not make JavaScript timers run while a Vercel instance is suspended.
