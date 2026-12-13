import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { mkdir } from "node:fs/promises";
import { initializeFixture } from "./fixture-database";

// This command never consumes production connection strings or Supabase keys.
await mkdir(".local/cms-postgres", { recursive: true });
const db = await PGlite.create(".local/cms-postgres");
if (!(await db.query("select 1 from pg_roles where rolname = 'anon'")).rows.length) {
  await initializeFixture(db);
}
if (!(await db.query<{ ready: string | null }>("select to_regclass('arnaud_cms.media_deletion_intents') as ready")).rows[0]?.ready) {
  throw new Error("This local database predates the current CMS. Move it aside before starting a new fixture.");
}
await db.exec("set role arnaud_cms_runtime");
const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 55439, maxConnections: 32 });
await server.start();
console.log("Isolated local CMS Postgres: 127.0.0.1:55439. No production systems are connected.");
async function stop() { await server.stop(); await db.close(); process.exit(0); }
process.once("SIGINT", stop); process.once("SIGTERM", stop);
