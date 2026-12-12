import { createClient } from "@supabase/supabase-js";
import { projectAccess } from "../shared-cms/access";

export const allowedUser = (id: unknown) => typeof id === "string" && id.length > 0 && (process.env.SUPABASE_ADMIN_USER_IDS ?? "").split(",").some(value => value.trim() === id);

// Call only after Auth.getUser verifies this token. Membership is evaluated as
// that user, never with the service-role client used by photograph operations.
export async function hasProjectAccess(token: string, id: string) {
  return projectAccess("arnaud", process.env.CMS_ACCESS_MODE, allowedUser(id), () => {
    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("User membership client unavailable.");
    const client = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    return client.rpc("cms_has_access", { p_project: "arnaud" });
  });
}
