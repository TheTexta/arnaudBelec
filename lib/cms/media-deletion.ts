import { createHmac, timingSafeEqual } from "node:crypto";
import { APIError, type PayloadRequest } from "payload";
import { isCmsUser } from "./auth";
import { assertOrigin, cmsEnabled } from "./session";
import { deleteUnusedOriginal, inspectDeletion, manifestDigest } from "./media-deletion-core";
import { mediaDeletionRepository } from "./media-deletion-repository";
import { deletionStorage } from "./media-deletion-storage";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" };
const uuid = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const enabled = () => process.env.ARNAUD_MEDIA_DELETION_ENABLED === "true";
type Plan = { id: string; actor: string; digest: string; expires: number };
function secret() {
  if (!process.env.PAYLOAD_SECRET || process.env.PAYLOAD_SECRET.length < 32) throw new Error("Deletion signing is not configured.");
  return process.env.PAYLOAD_SECRET;
}
function sign(plan: Plan) {
  const encoded = Buffer.from(JSON.stringify(plan)).toString("base64url");
  return `${encoded}.${createHmac("sha256", secret()).update(encoded).digest("base64url")}`;
}
function verify(token: unknown, id: string, actor: string): Plan {
  if (typeof token !== "string" || token.length > 2048) throw new APIError("Inspect this file and confirm it again.", 409);
  const [encoded, signature, extra] = token.split(".");
  const expected = createHmac("sha256", secret()).update(encoded).digest();
  const supplied = Buffer.from(signature ?? "", "base64url");
  if (extra || expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) throw new APIError("Inspect this file and confirm it again.", 409);
  const plan = JSON.parse(Buffer.from(encoded, "base64url").toString()) as Plan;
  if (plan.id !== id || plan.actor !== actor || !Number.isSafeInteger(plan.expires) || plan.expires <= Date.now() || plan.expires > Date.now() + 5 * 60_000) throw new APIError("This inspection expired or changed. Inspect the file and confirm it again.", 409);
  return plan;
}
function identity(req: PayloadRequest) {
  if (!cmsEnabled()) throw new APIError("Media is not enabled.", 404);
  if (!isCmsUser(req.user)) throw new APIError("Sign in to Arnaud’s admin.", 403);
  const id = String(req.routeParams?.id ?? "").toLowerCase();
  if (!uuid.test(id)) throw new APIError("Select a saved Media item.", 400);
  return { id, actor: String(req.user!.id) };
}
const failed = (error: unknown) => {
  const status = error instanceof APIError ? error.status : 409;
  return Response.json({ error: error instanceof APIError ? error.message : "Complete unused-file evidence could not be established, or a deletion needs reconciliation. No automatic retry is allowed. Inspect the Media record and retained deletion intent before continuing." }, { status, headers });
};

async function inspect(req: PayloadRequest, id: string) {
  const known = new Set(["cms-users", "posts", "media", "videos", "fashion-projects", "newsletter-subscribers", "newsletter-deliveries", "newsletter-recipients", "payload-kv", "payload-locked-documents", "payload-preferences", "payload-migrations", "payload-jobs"]);
  if (req.payload.config.collections.some(item => !known.has(item.slug)) || req.payload.config.globals.some(item => item.slug !== "site-settings")) throw new Error("An additional content scope needs explicit saved-use coverage.");
  if (await req.payload.collections.media.config.access.read?.({ req }) !== true) throw new Error("Complete Media access is unavailable.");
  for (const slug of ["posts", "videos", "fashion-projects"] as const) {
    const access = req.payload.collections[slug]?.config.access;
    if (await access?.read?.({ req }) !== true || await access?.readVersions?.({ req }) !== true) throw new Error("Complete saved-use access is unavailable.");
  }
  const settingsAccess = req.payload.config.globals.find(item => item.slug === "site-settings")?.access;
  if (await settingsAccess?.read?.({ req }) !== true || await settingsAccess?.readVersions?.({ req }) !== true) throw new Error("Complete settings/history access is unavailable.");
  const upload = req.payload.collections.media.config.upload;
  if (upload && typeof upload === "object" && upload.imageSizes?.length) throw new Error("Native derivative lineage is unsupported.");
  if (req.payload.config.jobs?.tasks?.length) throw new Error("Configured background jobs require separate review.");
  const storage = deletionStorage();
  try { return await inspectDeletion(mediaDeletionRepository(req.payload, String(req.user!.id)), storage, id); }
  finally { storage.close?.(); }
}

export async function mediaDeletionReview(req: PayloadRequest) {
  try {
    const { id, actor } = identity(req);
    if (!enabled()) return Response.json({ eligible: false, filename: "", blockers: ["Unused-file deletion is disabled. Existing Media and photograph catalogue inspection remain available."], plan: null }, { headers });
    const review = await inspect(req, id);
    return Response.json({
      eligible: Boolean(review.manifest), filename: review.filename, blockers: review.blockers,
      originalFiles: review.manifest ? 1 : null, derivativeFiles: review.manifest ? 0 : null,
      checkedAt: new Date().toISOString(),
      plan: review.manifest ? sign({ id, actor, digest: manifestDigest(review.manifest), expires: Date.now() + 5 * 60_000 }) : null,
    }, { headers });
  } catch (error) { return failed(error); }
}

export async function mediaDeleteUnused(req: PayloadRequest) {
  try {
    const { id, actor } = identity(req);
    try { assertOrigin(req.headers); } catch { throw new APIError("This request must come from Arnaud’s admin.", 403); }
    if (!enabled()) throw new APIError("Unused-file deletion is disabled.", 403);
    let data: Record<string, unknown>;
    try {
      const text = await req.text!();
      if (text.length > 4096) throw new Error("Too large");
      data = JSON.parse(text);
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Bad command");
    } catch { throw new APIError("Explicit file confirmation is required.", 400); }
    if (data.confirm !== true || typeof data.filename !== "string") throw new APIError("Explicit file confirmation is required.", 400);
    const plan = verify(data.plan, id, actor);
    const review = await inspect(req, id);
    if (!review.manifest || review.filename !== data.filename || manifestDigest(review.manifest) !== plan.digest) throw new APIError("This file or its saved uses changed. Inspect and confirm again; nothing was removed.", 409);
    const storage = deletionStorage();
    try { await deleteUnusedOriginal(mediaDeletionRepository(req.payload, actor), storage, review.manifest, actor); }
    finally { storage.close?.(); }
    return Response.json({ id, deleted: true }, { headers });
  } catch (error) { return failed(error); }
}
