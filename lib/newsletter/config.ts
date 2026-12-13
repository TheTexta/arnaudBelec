import type { Query } from "./store";

export function newsletterEnvironment() {
  if (process.env.ARNAUD_SITE_EXPANSION_ENABLED !== "true" || process.env.ARNAUD_NEWSLETTER_ENABLED !== "true" || process.env.ARNAUD_CMS_ENABLED !== "true") return null;
  const key = process.env.ARNAUD_NEWSLETTER_API_KEY ?? "";
  const from = process.env.ARNAUD_NEWSLETTER_FROM ?? "";
  const secret = process.env.ARNAUD_NEWSLETTER_TOKEN_SECRET ?? "";
  if (!/^re_[A-Za-z0-9_-]{16,}$/.test(key) || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(from) || /[\r\n]/.test(from) || secret.length < 32 || !process.env.ARNAUD_CMS_DATABASE_URL) return null;
  try {
    const origin = new URL(process.env.ARNAUD_CMS_ORIGIN ?? "");
    if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) return null;
    return { key, from, secret, origin: origin.origin };
  } catch { return null; }
}

// No database initialization, settings read or provider I/O while flags/config are off.
export async function newsletterConfigured(query?: Query): Promise<boolean> {
  if (!newsletterEnvironment()) return false;
  try {
    const pool = query ? null : (await import("../cms/database")).getPool();
    const read: Query = query ?? ((text, values) => pool!.query(text, values));
    // The main row is the publication, never the latest draft/history row.
    return (await read(`select id from arnaud_cms.site_settings
      where _status='published' and newsletter_enabled=true limit 1`)).rows.length === 1;
  } catch { return false; }
}
