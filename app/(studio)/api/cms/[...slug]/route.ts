import { localPreviewMedia, previewEnabled } from "@/lib/site/local-preview";
import { AdminRequestError, readAdminJson } from "@/lib/admin/server";
import { adaptiveReview } from "@/lib/cms/adaptive-review";
import { documentId, parseCommand, uuid } from "@/lib/cms/commands";
import { CmsError, getPool } from "@/lib/cms/database";
import { homepagePhotographs } from "@/lib/cms/homepage";
import { handleMedia, serveMediaFile } from "@/lib/cms/media";
import { kinds } from "@/lib/cms/model";
import { accessToken, assertOrigin, cmsEnabled, verifyToken } from "@/lib/cms/session";
import { siteExpansionEnabled } from "@/lib/cms/site-access";
import { readDocuments, readHistory, writeDocument } from "@/lib/cms/store";
import { hasPendingSharedMedia, sharedMediaEnabled, sharedMediaServer, syncSharedMedia } from "@/lib/cms/shared-media";
import { sharedMediaBase } from "@/lib/dextery-media/placements";

export const runtime = "nodejs";
export const maxDuration = 300;
type Context = { params: Promise<{ slug: string[] }> };
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" };
const missing = () => new Response(null, { status: 404, headers });

async function route(request: Request, context: Context) {
  if (previewEnabled()) {
    const media = await localPreviewMedia(request, (await context.params).slug);
    if (media) return media;
  }
  if (!cmsEnabled()) return missing();
  const { slug } = await context.params;
  const [section, name, item] = slug;
  const read = request.method === "GET" || request.method === "HEAD";
  try {
    if (section === "media" && name === "file" && slug.length === 3 && read) {
      return await serveMediaFile(request, item);
    }
    if (!["documents", "media", "photographs", "videos", "dextery-media", "dextery-publication"].includes(section)) return missing();
    if (section.startsWith("dextery-") && !sharedMediaEnabled()) return missing();
    if (!read) assertOrigin(request.headers);
    const editor = await verifyToken(accessToken(request.headers));
    if (!editor) throw new CmsError("Sign in to continue.", 401);
    if (section === "dextery-media") {
      // Next may normalize request.url to its internal host. The exact Studio
      // origin was checked above; use that same trusted origin for the SDK.
      const incoming = new URL(request.url);
      const trusted = new URL(read ? incoming.origin : process.env.ARNAUD_CMS_ORIGIN!);
      trusted.pathname = incoming.pathname;
      trusted.search = incoming.search;
      return sharedMediaServer().proxy(read ? request : new Request(trusted, request), sharedMediaBase);
    }
    if (section === "dextery-publication") {
      if (request.method !== "POST" || slug.length !== 3 ||
          !(name === "posts" || siteExpansionEnabled() && (name === "videos" || name === "fashion-projects"))) return missing();
      // Only reconcile intents committed by a document Publish/Unpublish. The
      // browser cannot submit an asset ID, reference, or desired state here.
      return Response.json({ pending: await syncSharedMedia(name, uuid(item)) }, { headers });
    }
    if (section === "media") return await handleMedia(request, slug.slice(1));
    if (siteExpansionEnabled() && read) {
      if (section === "photographs" && slug.length === 1) {
        return Response.json({ docs: await homepagePhotographs() }, { headers });
      }
      if (section === "videos" && slug.length === 3 && item === "adaptive-review") {
        return Response.json(await adaptiveReview(uuid(name)), { headers });
      }
    }
    if (section !== "documents" || slug.length !== 2) return missing();
    const kind = kinds.find(value => value === name);
    if (!kind || (kind !== "posts" && !siteExpansionEnabled())) return missing();
    if (read) {
      const query = new URL(request.url).searchParams;
      const id = query.get("id");
      const docs = query.get("history") === "1"
        ? await readHistory(kind, documentId(kind, id))
        : await readDocuments(kind, query.get("live") === "1" ? "live" : "edit", id === null ? undefined : documentId(kind, id));
      if (sharedMediaEnabled() && id && docs.length === 1 && query.get("history") !== "1" && query.get("live") !== "1") {
        docs[0].sharedMediaPending = await hasPendingSharedMedia(getPool(), kind, documentId(kind, id));
      }
      return Response.json({ docs }, { headers });
    }
    if (request.method !== "POST") return missing();
    const command = parseCommand(kind, await readAdminJson(request, 2 * 1024 * 1024));
    return Response.json({ doc: await writeDocument(kind, command) }, { headers });
  } catch (error) {
    if (error instanceof CmsError || error instanceof AdminRequestError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    // Never echo SQL diagnostics, file capabilities or unpublished content.
    return Response.json({ error: read ? "Couldn’t load this section. Try again." : "Change not confirmed. Check the saved version before retrying." }, { status: 503, headers });
  }
}

export { route as GET, route as POST, route as PATCH };
