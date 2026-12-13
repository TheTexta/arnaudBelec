import { isMediaId, liveMediaClause, MediaError, type MediaDatabase } from "./media-core";

export const MEDIA_USAGE_LIMIT = 25;
type Scope = "posts" | "videos" | "fashion-projects" | "site-settings";
export type MediaUsage = {
  source: Scope;
  title: string;
  state: "published" | "unpublished-main" | "latest-draft" | "history";
  retainedOnly: boolean;
  href: string;
  updatedAt: string | null;
};
export type MediaUsageReport = {
  mediaId: string;
  checkedAt: string;
  visibility: "public" | "private" | "unknown";
  verified: boolean;
  usage: MediaUsage[];
  coverage: { source: Scope; area: "main" | "versions"; state: "complete" | "limited" | "unavailable" | "disabled" }[];
};
const sources: Scope[] = ["posts", "videos", "fashion-projects", "site-settings"];
const settingsImages = ["photography", "journal", "video", "fashion"].map(key => `homepage_${key}_image_id`);
const time = (value: unknown) => value instanceof Date ? value.toISOString()
  : typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;

function usageQuery(source: Scope, area: "main" | "versions") {
  const table = source.replaceAll("-", "_");
  const versions = area === "versions";
  const name = versions ? `_${table}_v` : table;
  const prefix = versions ? "version_" : "";
  const retainedFields = source === "site-settings" ? ["ambient_audio_id", ...settingsImages]
    : source === "posts" ? [] : ["cover_id", "film_id"];
  const retained = retainedFields.map(field => `d.${prefix}${field} = $1::uuid`).join(" OR ") || "false";
  const indexed = `EXISTS (SELECT 1 FROM arnaud_cms.${name}_rels r
    WHERE r.parent_id = d.id AND r.path = '${versions ? "version." : ""}mediaReferences' AND r.media_id = $1::uuid)`;
  // All interpolated identifiers come from the fixed source/area lists above.
  return `SELECT d.id, ${versions && source !== "site-settings" ? "d.parent_id" : "NULL::uuid"} AS parent_id,
    ${source === "site-settings" ? "'Site settings'" : `d.${prefix}title`} AS title,
    d.${prefix}_status AS status, d.updated_at,
    ${versions ? "d.latest" : "false"} AS latest, ${indexed} AS indexed
    FROM arnaud_cms.${name} d
    WHERE (${indexed}) OR (${retained})
    ORDER BY d.updated_at DESC NULLS LAST, d.id LIMIT ${MEDIA_USAGE_LIMIT + 1}`;
}

/** Trusted editor-only caller. No content bodies, storage keys or hashes escape. */
export async function getMediaUsage(db: MediaDatabase, value: unknown, expansion = true): Promise<MediaUsageReport> {
  if (!isMediaId(value)) throw new MediaError("Select a Media item.", 400);
  const id = value.toLowerCase();
  const media = (await db.query("SELECT verified FROM arnaud_cms.media WHERE id = $1::uuid", [id])).rows[0];
  if (!media) throw new MediaError("Media item not found.", 404);
  const report: MediaUsageReport = {
    mediaId: id, checkedAt: new Date().toISOString(), visibility: "unknown",
    verified: media.verified === true, usage: [], coverage: [],
  };
  await Promise.all(sources.map(async source => {
    if (source !== "posts" && !expansion) {
      for (const area of ["main", "versions"] as const) report.coverage.push({ source, area, state: "disabled" });
      return;
    }
    await Promise.all((["main", "versions"] as const).map(async area => {
      try {
        const { rows } = await db.query(usageQuery(source, area), [id]);
        let incomplete = false;
        for (const item of rows.slice(0, MEDIA_USAGE_LIMIT)) {
          const versions = area === "versions";
          const parent = versions ? item.parent_id : item.id;
          if (source !== "site-settings" && !isMediaId(parent)) incomplete = true;
          const base = source === "site-settings" ? "/cms/globals/site-settings"
            : isMediaId(parent) ? `/cms/collections/${source}/${encodeURIComponent(parent)}` : `/cms/collections/${source}`;
          report.usage.push({
            source, title: typeof item.title === "string" ? item.title.slice(0, 200) || "Untitled" : "Untitled",
            state: !versions ? item.status === "published" ? "published" : "unpublished-main"
              : item.latest === true && item.status === "draft" ? "latest-draft" : "history",
            retainedOnly: item.indexed !== true,
            href: versions && isMediaId(item.id) && (source === "site-settings" || isMediaId(parent))
              ? `${base}/versions/${encodeURIComponent(item.id)}` : base,
            updatedAt: time(item.updated_at),
          });
        }
        report.coverage.push({ source, area, state: incomplete ? "unavailable" : rows.length > MEDIA_USAGE_LIMIT ? "limited" : "complete" });
      } catch {
        report.coverage.push({ source, area, state: "unavailable" });
      }
    }));
  }));
  // Visibility is an exact, fresh query, never inferred from a bounded history
  // summary, a retained field or a formerly published snapshot.
  if (!report.verified) report.visibility = "private";
  else try {
    const { rows } = await db.query(`SELECT EXISTS (
      SELECT 1 FROM arnaud_cms.media m WHERE m.id = $1::uuid AND ${liveMediaClause(expansion)}
    ) AS allowed`, [id]);
    report.visibility = rows[0]?.allowed === true ? "public" : rows[0]?.allowed === false ? "private" : "unknown";
  } catch { report.visibility = "unknown"; }
  const rank = { published: 0, "latest-draft": 1, "unpublished-main": 2, history: 3 };
  report.usage.sort((a, b) => rank[a.state] - rank[b.state] || sources.indexOf(a.source) - sources.indexOf(b.source) ||
    (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.href.localeCompare(b.href));
  report.coverage.sort((a, b) => sources.indexOf(a.source) - sources.indexOf(b.source) || a.area.localeCompare(b.area));
  return report;
}
