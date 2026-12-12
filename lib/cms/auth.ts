import type { AuthStrategy, Payload } from "payload";
import { accessToken, allowedUser, cmsEnabled, verifyToken } from "./session";

// Shared-mode grants are server-local and request-bound. A caller-supplied
// Payload user object or a persisted identity row is not membership evidence.
// Next can load the config and server views from different module bundles; keep
// one weak identity registry per server runtime, not one per bundled module.
const authenticatedKey: unique symbol = Symbol.for("arnaud.cms.authenticated-project-users");
const runtime = globalThis as typeof globalThis & { [authenticatedKey]?: WeakSet<object> };
const authenticated = runtime[authenticatedKey] ??= new WeakSet<object>();
export function isCmsUser(user: unknown): boolean {
  if (!user || typeof user !== "object") return false;
  const value = user as Record<string, unknown>;
  if (value.collection !== "cms-users" || value._strategy !== "supabase") return false;
  const mode = process.env.CMS_ACCESS_MODE;
  if (mode === "shared") return authenticated.has(user);
  if (mode && !["legacy", "shadow"].includes(mode)) return false;
  return allowedUser(value.id);
}

export const supabaseStrategy: AuthStrategy = {
  name: "supabase",
  authenticate: async ({ headers, payload, req }) => {
    if (!cmsEnabled()) return { user: null };
    const token = accessToken(headers, !!req?.method && !["GET", "HEAD", "OPTIONS"].includes(req.method));
    const identity = await verifyToken(token);
    if (!identity) return { user: null };
    const found = await payload.find({ collection: "cms-users", where: { id: { equals: identity.id } }, limit: 1, depth: 0, overrideAccess: true });
    if (!found.docs.length) return { user: null };
    const user = { ...found.docs[0], id: identity.id, email: identity.email, exp: identity.exp, collection: "cms-users" as const, _strategy: "supabase" };
    if (process.env.CMS_ACCESS_MODE === "shared") authenticated.add(user);
    return { user };
  },
};

// Only called after server-side Supabase verification. This is an identity map,
// never a new password, registration path, or independent source of permissions.
export async function provisionIdentity(payload: Payload, identity: { id: string; email: string }) {
  const found = await payload.find({ collection: "cms-users", where: { id: { equals: identity.id } }, limit: 1, overrideAccess: true });
  if (found.docs.length) return found.docs[0];
  try { return await payload.create({ collection: "cms-users", data: { id: identity.id, email: identity.email }, overrideAccess: true }); }
  catch (error) {
    const raced = await payload.find({ collection: "cms-users", where: { id: { equals: identity.id } }, limit: 1, overrideAccess: true });
    if (raced.docs.length) return raced.docs[0];
    throw error;
  }
}
