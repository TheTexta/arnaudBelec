# Local validation and runtime-read boundaries

## Standard commands

| Command | What it checks |
| --- | --- |
| `npm run doctor` | Read-only Node support and all direct installed dependency versions against `package-lock.json`. No `.env`, providers or writes. |
| `npm run check` | ESLint with zero warnings, then TypeScript. |
| `npm run lint:fix` | Runs ESLint and applies its automatic fixes. |
| `npm test`, `npm run test:unit` | All `*.test.mjs`, `*.test.ts`, `*.test.tsx` under `lib`, `components`, `scripts`, including isolated PGlite integration tests, serially. |
| `npm run test:coverage` | The same suite with Node's native coverage report for loaded repository code, excluding test files. No threshold is enforced. |
| `npm run build:offline` | Real production Webpack build with integrations disabled, no inherited service credentials, no Next `.env` loading and non-loopback Node I/O denied. |
| `npm run verify` | `check`, unit/integration tests, then the offline production build. |
| `npm run test:e2e` | Offline production build, real HTTP route/rendering checks with CMS disabled, and a headless Chromium check of public Index navigation. |
| `npm run test:e2e:built` | The same HTTP and Chromium checks, reusing the preceding **offline** `.next` build. CI uses this after `verify`. |

The end-to-end commands require the Playwright headless shell:
`npm exec -- playwright install --only-shell chromium` (add `--with-deps` on
Linux if needed). They run Chromium with reduced motion, testing Index opening,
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

All public CMS reads in `lib/site/public.ts` and `lib/blog/public.ts` use React
`cache` for deduplication within one server render. Project curation uses a bounded,
canonical primitive key, so separate equivalent ID arrays share a query.
These queries still explicitly use anonymous, published-only access.

On recognized connection failures, one warm process can reuse **only the published
intro string** for less than five minutes from the start of the successful read.
Every new render attempts a live read. Missing, unpublished or denied settings
invalidate the local fallback. Separate warm instances can retain the prose
until the deadline. Never reuse populated media, contact links, publication
state, references or adaptive playback decisions on failure.

Public pages remain `force-dynamic`; settings/detail reads shared by layouts,
metadata and pages use the same request cache. Admin/private reads, preview drafts,
CMS client initialization, media routes and publication-authority reads have no
new cache. Media still checks live references on each new request and fails closed
if that check fails; the existing short-lived delivery redirects are unchanged.
Request memoization is not authorization and cannot retract bytes already delivered.

## PgBouncer idle-error investigation

The production observation was nine Vercel `client_idle_timeout` events in one
error group over seven days. The events do not establish visitor impact.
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
