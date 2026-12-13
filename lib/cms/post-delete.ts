import { sql } from "@payloadcms/db-postgres";
import { APIError, type Access, type CollectionBeforeOperationHook, type PayloadRequest } from "payload";
import { isCmsUser } from "./auth";
import { nativeEditRevision, nativeTransaction } from "./native-write";
import { assertOrigin, cmsEnabled } from "./session";

type DeleteCommand = { id: string; editRevision: number; title: string };
// Only this authenticated endpoint can grant one request the native delete
// permission. JSON/context/query parameters cannot manufacture this capability.
const commands = new WeakMap<PayloadRequest, DeleteCommand>();
const responseHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" };
const uuid = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export const deletePostAccess: Access = ({ id, req }) => {
  const command = commands.get(req);
  return Boolean(isCmsUser(req.user) && command && command.id === id);
};

export const guardPostDelete: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation !== "delete") return args;
  const command = commands.get(req);
  if (!isCmsUser(req.user) || !command || !("id" in args) || args.id !== command.id || args.overrideAccess !== false || args.overrideLock !== false) {
    throw new APIError("Use the confirmed Delete post action in the Journal editor.", 403);
  }
  const db = await nativeTransaction(req, "Journal");
  // All native saves, publication and restore acquire this same parent-row lock.
  // It covers the revision check, native version removal and parent deletion.
  const { rows: [current] } = await db.execute(sql`select edit_revision, _status from arnaud_cms.posts where id = ${command.id}::uuid for update`);
  if (!current) throw new APIError("This post no longer exists. Return to the Journal list.", 404);
  if (current._status !== "draft") throw new APIError("Unpublish this post first. Deletion never unpublishes a live post.", 409);
  if (command.editRevision !== nativeEditRevision(current.edit_revision, "journal")) throw new APIError("This post changed in another tab. Reload and confirm its deletion again.", 409);
  // A private autosave's title can differ from the main row's retained title.
  const latest = await req.payload.findByID({ collection: "posts", id: command.id, draft: true, depth: 0, overrideAccess: false, req, select: { title: true } });
  if (latest.title !== command.title) throw new APIError("The saved post title changed. Reload and confirm its deletion again.", 409);
  return args;
};

export async function deletePostEndpoint(req: PayloadRequest) {
  try {
    if (!cmsEnabled()) throw new APIError("Journal is not enabled.", 404);
    if (!isCmsUser(req.user)) throw new APIError("Sign in to Arnaud’s admin.", 403);
    // Require the exact admin origin even for bearer-authenticated requests.
    try { assertOrigin(req.headers); } catch { throw new APIError("This request must come from Arnaud’s admin.", 403); }
    const id = req.routeParams?.id;
    if (!uuid(id)) throw new APIError("Select a saved Journal post.", 400);
    let data: Record<string, unknown>;
    try {
      const text = await req.text!();
      if (text.length > 4096) throw new Error("Too large");
      data = JSON.parse(text);
      if (!data || Array.isArray(data) || typeof data !== "object") throw new Error("Invalid command");
    } catch { throw new APIError("Confirm the saved post before deleting it.", 400); }
    if (data.confirm !== true || typeof data.title !== "string" || !data.title.length || data.title.length > 200 || !Number.isSafeInteger(data.editRevision) || Number(data.editRevision) < 0) {
      throw new APIError("Confirm the saved post title and revision before deleting it.", 400);
    }
    commands.set(req, { id, title: data.title, editRevision: data.editRevision as number });
    // Native Payload owns transaction rollback, document-lock checks, versions,
    // relationship rows and preferences. Never delete related Media or R2 bytes.
    await req.payload.delete({ collection: "posts", id, req, depth: 0, overrideAccess: false, overrideLock: false });
    return Response.json({ id }, { headers: responseHeaders });
  } catch (error) {
    const status = error instanceof APIError ? error.status : 503;
    return Response.json({ error: error instanceof APIError ? error.message : "Deletion could not be completed. Reload the Journal list before retrying." }, { status, headers: responseHeaders });
  } finally {
    commands.delete(req);
  }
}
