# CMS PostgreSQL gateway operations

Canonical build/Compose/config files are in
[`deploy/cms/gateway`](../deploy/cms/gateway/README.md). This guide preserves the
repository's recorded operating constraints and dated acceptance evidence; it is
not a fresh inspection of production.

## Topology and authentication boundaries

The recorded Coolify service is `arnaud-cms-postgres-gateway`
(`ehzkm8hiqxagidg4ztqbljwx`). Its DNS-only CNAME
`arnaud-cms-db.dextery.dev` follows `api.dextery.dev`, avoiding a duplicated dynamic
address. Ordinary Cloudflare HTTP proxying is not suitable for this PostgreSQL
endpoint.

The existing Traefik `https` entrypoint handles PostgreSQL STARTTLS, exact HostSNI
routing and Let's Encrypt renewal. The original rollout required no shared-proxy
restart, listener, router forwarding or host PostgreSQL port. Node-pg must use
`sslmode=verify-full`. The two private Docker hops after Traefik are plaintext,
not end-to-end database TLS.

The container joins the Supabase network; the recorded Coolify deployment also
had its resource network. Preserve no host database-port mapping, one non-root
read-only instance, six ordinary backend sessions, zero reserve and 120 clients.
Cancellation can use additional short-lived transport sockets. Traefik's
30-connection middleware is per source, not the global client bound.
Runtime-role timeouts affect only Arnaud; PgBouncer separately enforces its own
limits. Shared database settings were not changed.

The read-only host mount is `/home/dextery/.local/share/arnaud-cms-gateway/`,
UID 1000, directory 0700/files 0600. `users.txt` contains exactly one runtime SCRAM
verifier identical to PostgreSQL's; independent verifiers for the same password
do not work for pass-through SCRAM. `runtime.hba` rejects other users/databases
and the PgBouncer console. There is no forced backend user or privileged
`auth_query`. Migrator credentials stay off PgBouncer/Vercel.

Rotate PostgreSQL, the private auth file, Vercel's server-only runtime URL and this
dedicated pooler together under explicit approval. Hiding CMS does not invalidate
a database credential or drain pooled sessions.

## Image replacement and configuration changes

The Dockerfile builds PgBouncer 1.26.1 from a verified archive and pinned official
Alpine base; APK versions resolve at build time. The recorded verified binary used
libevent 2.1.13 and OpenSSL 3.5.9. The Compose image is a pinned digest local to the
server, not a public registry artifact.

For approved recovery/upgrade, rebuild, verify, record the new digest and update
Coolify explicitly. Avoid overlapping replicas: two pools defeat the six-backend
budget. Preserve routing, read-only mount/security settings and absence of host
database ports.

For a separately reviewed configuration-only change, retain an exact backup and
atomically replace the intended file through the existing host mount. The recorded
capacity correction used SIGHUP on the one PgBouncer process, not shared-service
restarts. Do not reuse that authority for auth/HBA/TLS/grant/port changes.

## Explicit readiness verification

Inspect `scripts/cms/verify-gateway.mjs` before running it. It targets the exact
public hostname/runtime user and checks TLS/SCRAM, backend identity, effective
cross-site/DDL/privileged-function denial, wrong credentials/database/console,
plaintext and incorrect/untrusted TLS/SNI rejection, concurrent named prepared
queries and backend budget. It attempts denied DDL inside a rolled-back
transaction. Production probes require specific authorization.

After installing the app's locked dependencies, supply the current runtime URL
through an approved secret mechanism as `ARNAUD_CMS_DATABASE_URL`, including
`sslmode=verify-full`. The script does not load `.env.local`. From the repository
root, ensure its ignored output directory exists, then run:

```sh
mkdir -p .local/cms-migration-20261102
node scripts/cms/verify-gateway.mjs
```

The receipt is `.local/cms-migration-20261102/gateway-verification.json`. Keep
secrets out of command arguments/logs. The container healthcheck is only
process/config liveness and does not replace external verified TLS/auth/query
probes.

## Extension maintenance

Run the owning shared-infrastructure repository's pg-net and pgsodium `audit.sql`
files after identity provisioning and before/after extension maintenance.
The recorded approved pgsodium repair removed PUBLIC EXECUTE from eight privileged
functions while preserving all 29 old roles; it did not invoke crypto/key functions
or redesign other projects' authorization. Upgrades can reintroduce defaults:
block gateway reconnection, review/audit, then explicitly restore access.

## Recorded acceptance and recovery

- **2026-11-02:** all 13 gateway groups passed, including 24 prepared queries using
  three runtime backends. Native Payload rehearsal separately checked restricted
  login/migration/import, conflict rollback and fixture-only publish/unpublish.
  Production import/readback passed through the verified gateway. Counts and
  limitations remain in [the cutover record](payload-cutover.md).
- **2026-11-03:** the approved native reset rotated only Arnaud's runtime password,
  installed the identical new PostgreSQL verifier in private `users.txt` and
  restarted only this gateway. New TLS/identity checks passed; the old credential
  was rejected. Endpoint, username, image, transport/budgets and other sites stayed
  unchanged. Historical local runtime credentials are invalid. Legacy journal
  DML/RPC grants remain revoked; native activation is
  [`activate-native-runtime.sql`](../deploy/cms/activate-native-runtime.sql).
- **2026-11-06:** simultaneous Fashion staging/live deployments exposed the old
  30-client admission limit. Only four PgBouncer admission limits were raised to
  120 under approval, retaining six backends, no reserve, per-source Traefik 30,
  128 MiB and the 1024-descriptor soft limit. Exact-hash backup/atomic replacement
  plus SIGHUP left auth/HBA/TLS/routes/grants/ports unchanged. Thirty-six concurrent
  unauthenticated SCRAM challenges, forbidden-user/database denials and three
  configuration-boundary tests passed, **not an authenticated-query load test**.
  Post-promotion checks recorded health, two runtime backends and 1.023 MiB of
  128 MiB memory. See [Circle of Fashion](circle-of-fashion.md#gateway-correction-independently-applied).

After the irreversible native reset, an old app deployment is not a journal data
rollback and can be schema-incompatible. Use the explicitly reviewed forward-repair
or recovery plan in [the native journal guide](native-payload-journal.md#controlled-reset-and-cutover).
Disabling CMS leaves photography administration, not the retired journal writer.
Do not restart shared Supabase, open 5432/6432, remove volumes or weaken TLS.
