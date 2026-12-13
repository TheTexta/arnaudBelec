type SessionListener = (error: string | null) => void;
const refreshPath = "/api/cms/cms-users/refresh-token";
const listeners = new Set<SessionListener>();
let expiry: number | null = null;
let renewal: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

function sessionError(message = "Your session could not be renewed. Your edits are still here. Sign in in another tab, then save again.") {
  return Object.assign(new Error(message), { status: 401, code: "session-refresh-failed" });
}

function notify(error: string | null) { listeners.forEach(listener => listener(error)); }

function schedule() {
  clearTimeout(timer);
  if (!listeners.size || expiry === null) return;
  timer = setTimeout(() => { void refreshSession().catch(() => {}); }, Math.max(1000, Math.min(2_147_483_647, expiry * 1000 - Date.now() - 60_000)));
}

async function refreshSession() {
  if (renewal) return renewal;
  renewal = (async () => {
    try {
      const response = await fetch(refreshPath, { method: "POST", credentials: "same-origin", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.user || typeof data.exp !== "number" || !Number.isFinite(data.exp) || data.exp * 1000 <= Date.now()) throw sessionError();
      expiry = data.exp; notify(null); schedule();
    } catch {
      clearTimeout(timer); expiry = null;
      const error = sessionError(); notify(error.message); throw error;
    } finally { renewal = null; }
  })();
  return renewal;
}

/** Mount once in the authenticated shell. Cookies remain HttpOnly. */
export function startCmsSessionRefresh(listener: SessionListener, verifiedExpiry?: number) {
  if (verifiedExpiry) expiry = verifiedExpiry;
  listeners.add(listener);
  function check() {
    if (document.visibilityState !== "hidden" && (expiry === null || expiry * 1000 - Date.now() < 90_000)) void refreshSession().catch(() => {});
  }
  check(); schedule();
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
    if (!listeners.size) clearTimeout(timer);
  };
}

export async function cmsRequest(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");
  const authEndpoint = /^\/api\/cms\/cms-users\/(?:login|logout|refresh-token)(?:\?|$)/.test(path);
  // Renew before sending a mutation, never replay one whose outcome might be
  // unknown. A definite 401 on a read permits one refresh and one read retry.
  if (!authEndpoint && renewal) await renewal;
  else if (!authEndpoint && expiry !== null && expiry * 1000 - Date.now() < 60_000) await refreshSession();
  init.signal?.throwIfAborted();
  const send = () => fetch(path, { ...init, headers, credentials: "same-origin" as const, cache: "no-store" as const });
  let response = await send();
  if (response.status === 401 && !authEndpoint && ["GET", "HEAD"].includes((init.method ?? "GET").toUpperCase())) {
    await refreshSession();
    init.signal?.throwIfAborted();
    response = await send();
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 401 && !authEndpoint
      ? "Your session expired. Your edits are still here. Sign in in another tab, then save again. This request was not retried."
      : data.error ?? data.errors?.[0]?.message ?? "The request failed. Try again.";
    if (response.status === 401 && !authEndpoint) { clearTimeout(timer); expiry = null; notify(message); }
    throw Object.assign(new Error(message), { status: response.status, code: data.code });
  }
  if (authEndpoint && typeof data.exp === "number" && Number.isFinite(data.exp)) { expiry = data.exp; schedule(); }
  return data as Record<string, unknown>;
}
