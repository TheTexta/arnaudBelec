import { APIError, type CollectionSlug, type GlobalSlug, type PayloadRequest, type SelectIncludeType, type Where } from "payload";
import { isCmsUser } from "./auth";
import { mediaId, siteExpansionEnabled } from "./site-access";
import { HOME_SECTIONS } from "../site/homepage";

export const MEDIA_USAGE_LIMIT = 25;
type Scope = "posts" | "videos" | "fashion-projects" | "site-settings";
type Raw = Record<string, unknown>;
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
const object = (value: unknown): Raw => value && typeof value === "object" ? value as Raw : {};
const uuid = (value: unknown): value is string => typeof value === "string" && /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value);
const contains = (values: unknown, id: string) => Array.isArray(values) && values.some(value => mediaId(value) === id);
const timestamp = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" };

function uses(record: Raw, source: Scope, id: string) {
  const indexed = contains(record.mediaReferences, id);
  // Retained inactive upload/homepage choices are still relationships, but do
  // not grant public access. Never infer a grant from these descriptive fields.
  const retained = source === "site-settings"
    ? mediaId(record.ambientAudio) === id || HOME_SECTIONS.some(({ key }) => mediaId(object(object(record.homepage)[key]).image) === id)
    : source !== "posts" && mediaId(record.film) === id;
  return { referenced: indexed || retained, retainedOnly: !indexed };
}

function whereUsed(source: Scope, id: string, prefix = ""): Where {
  const paths = ["mediaReferences", ...(source === "site-settings"
    ? ["ambientAudio", ...HOME_SECTIONS.map(({ key }) => `homepage.${key}.image`)]
    : source === "posts" ? [] : ["film"])];
  return { or: paths.map(path => ({ [`${prefix}${path}`]: { in: [id] } })) };
}

function selection(source: Scope): SelectIncludeType {
  return {
    _status: true, mediaReferences: true, updatedAt: true,
    ...(source === "site-settings" ? { ambientAudio: true, homepage: Object.fromEntries(HOME_SECTIONS.map(({ key }) => [key, { image: true as const }])) } : { title: true }),
    ...(source !== "site-settings" && source !== "posts" ? { film: true } : {}),
  };
}

export async function getMediaUsage(req: PayloadRequest, value: unknown): Promise<MediaUsageReport> {
  if (!isCmsUser(req.user)) throw new APIError("Sign in to Arnaud’s admin.", 403);
  if (!uuid(value)) throw new APIError("Select a Media item.", 400);
  const id = value.toLowerCase();
  const media = await req.payload.findByID({ collection: "media", id, depth: 0, overrideAccess: false, req, disableErrors: true, select: { verified: true } });
  if (!media) throw new APIError("Media item not found.", 404);
  const report: MediaUsageReport = { mediaId: id, checkedAt: new Date().toISOString(), visibility: "unknown", verified: media.verified === true, usage: [], coverage: [] };
  const expansion = siteExpansionEnabled();
  const scopes: Scope[] = ["posts", "videos", "fashion-projects", "site-settings"];

  // At most eight narrow, depth-zero queries after the Media read. Library
  // cells invoke this only on demand, never one scan per visible row on load.
  await Promise.all(scopes.map(async source => {
    if (source !== "posts" && !expansion) {
      for (const area of ["main", "versions"] as const) report.coverage.push({ source, area, state: "disabled" });
      return;
    }
    const select = selection(source);
    const options = { depth: 0, overrideAccess: false, req, showHiddenFields: true };
    // Payload 3.92 does not pass showHiddenFields to where validation. Only
    // fixed, server-built queries on the hidden index may use the override,
    // after the corresponding access rule grants unrestricted read below.
    const query = { ...options, overrideAccess: true, limit: MEDIA_USAGE_LIMIT, page: 1, pagination: true, where: whereUsed(source, id), sort: "-updatedAt" };
    const versionQuery = {
      ...query, where: whereUsed(source, id, "version."),
      // Global versions use the outer projection for afterRead and the nested
      // projection for DB columns. Supply both or Payload drops the relations.
      select: { ...(source === "site-settings" ? select : { parent: true as const }), latest: true as const, updatedAt: true as const, version: select },
    };
    await Promise.all((["main", "versions"] as const).map(async area => {
      try {
        if (area === "versions" || source !== "site-settings") {
          const access = source === "site-settings"
            ? req.payload.config.globals.find(global => global.slug === source)?.access
            : req.payload.collections[source].config.access;
          const rule = area === "versions" ? access?.readVersions : access?.read;
          if (await rule?.({ req }) !== true) throw new Error("Usage read restricted.");
        }
        const result = area === "main"
          ? source === "site-settings"
            ? { docs: [await req.payload.findGlobal({ ...options, slug: source as GlobalSlug, draft: false, select })], hasNextPage: false }
            : await req.payload.find({ ...query, collection: source as CollectionSlug, draft: false, select })
          : source === "site-settings"
            ? await req.payload.findGlobalVersions({ ...versionQuery, slug: source as GlobalSlug })
            : await req.payload.findVersions({ ...versionQuery, collection: source as CollectionSlug });
        const limited = result.hasNextPage || result.docs.length > MEDIA_USAGE_LIMIT ||
          ("totalDocs" in result && typeof result.totalDocs === "number" && result.totalDocs > result.docs.length);
        let incomplete = false;
        for (const value of result.docs.slice(0, MEDIA_USAGE_LIMIT)) {
          const item = object(value), record = area === "versions" ? object(item.version) : item;
          const use = uses(record, source, id);
          if (!use.referenced) {
            // Only the settings singleton is unfiltered. A match without
            // projected references elsewhere cannot establish a denial.
            if (area !== "main" || source !== "site-settings") incomplete = true;
            continue;
          }
          const parent = area === "versions" ? mediaId(item.parent) : mediaId(item);
          const versionId = mediaId(item);
          if (source !== "site-settings" && !uuid(parent)) {
            incomplete = true;
            continue;
          }
          const base = source === "site-settings" ? "/cms/globals/site-settings" : `/cms/collections/${source}/${encodeURIComponent(parent!)}`;
          report.usage.push({
            source, title: source === "site-settings" ? "Site settings" : typeof record.title === "string" ? record.title.slice(0, 200) || "Untitled" : "Untitled",
            state: area === "main" ? record._status === "published" ? "published" : "unpublished-main" : item.latest === true && record._status === "draft" ? "latest-draft" : "history",
            retainedOnly: use.retainedOnly,
            href: area === "versions" && uuid(versionId) ? `${base}/versions/${encodeURIComponent(versionId)}` : base,
            updatedAt: timestamp(item.updatedAt ?? record.updatedAt),
          });
        }
        report.coverage.push({ source, area, state: incomplete ? "unavailable" : limited ? "limited" : "complete" });
      } catch {
        // A failed scope never masquerades as no usage or public denial. Do not
        // expose raw DB/auth errors or private document bodies.
        report.coverage.push({ source, area, state: "unavailable" });
      }
    }));
  }));

  const publicUse = report.usage.some(use => use.state === "published" && !use.retainedOnly);
  const mainComplete = report.coverage.filter(check => check.area === "main").every(check => check.state === "complete" || check.state === "disabled");
  report.visibility = !report.verified ? "private" : publicUse ? "public" : mainComplete ? "private" : "unknown";
  const rank = { published: 0, "latest-draft": 1, "unpublished-main": 2, history: 3 };
  report.usage.sort((a, b) => rank[a.state] - rank[b.state] || scopes.indexOf(a.source) - scopes.indexOf(b.source) || (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.href.localeCompare(b.href));
  report.coverage.sort((a, b) => scopes.indexOf(a.source) - scopes.indexOf(b.source) || a.area.localeCompare(b.area));
  return report;
}

export async function mediaUsageEndpoint(req: PayloadRequest) {
  try {
    return Response.json(await getMediaUsage(req, req.routeParams?.id), { headers });
  } catch (error) {
    const status = error instanceof APIError && [400, 403, 404].includes(error.status) ? error.status : 503;
    const message = status === 403 ? "Sign in to Arnaud’s admin." : status === 404 ? "Media item not found." : status === 400 ? "Select a Media item." : "Usage check unavailable. Retry after signing in.";
    return Response.json({ error: message }, { status, headers });
  }
}
