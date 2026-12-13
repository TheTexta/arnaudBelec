import { Pool } from "pg";
import { cmsPoolOptions, observeCmsPool } from "./pool";

export class CmsError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// One pool per server process, including across separately bundled route handlers.
const runtime = globalThis as typeof globalThis & { arnaudCmsPool?: Pool };
export function getPool(): Pool {
  const connectionString = process.env.ARNAUD_CMS_DATABASE_URL;
  if (!connectionString || process.env.ARNAUD_CMS_ENABLED !== "true") {
    throw new CmsError("The editor database is unavailable.", 503);
  }
  if (!runtime.arnaudCmsPool) {
    const pool = new Pool({ ...cmsPoolOptions, connectionString });
    observeCmsPool(pool);
    runtime.arnaudCmsPool = pool;
  }
  return runtime.arnaudCmsPool;
}
