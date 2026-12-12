import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyToken } from "./session";
import { isCmsUser, supabaseStrategy } from "./auth";
import { authorizeAdmin } from "../admin/server";

test("legacy, shadow and shared gate both Payload and existing admin with verified user's RPC context", async () => {
  const env = { ...process.env }, fetch = globalThis.fetch, warn = console.warn;
  const id = "32345678-1234-4234-8234-123456789abc";
  const token = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.fixture`;
  const calls: { path: string; auth: string | null; body: unknown }[] = [];
  let granted: unknown = true, authValid = true, rpcFailed = false;
  try {
    Object.assign(process.env, {
      ARNAUD_CMS_ENABLED: "true", SUPABASE_URL: "https://auth.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon",
      SUPABASE_SERVICE_ROLE_KEY: "fixture-service-never-membership", SUPABASE_ADMIN_USER_IDS: id,
    });
    delete process.env.CMS_ACCESS_MODE;
    console.warn = () => {};
    globalThis.fetch = async (input, init) => {
      const path = new URL(String(input)).pathname;
      const headers = new Headers(init?.headers);
      calls.push({ path, auth: headers.get("authorization"), body: init?.body ? JSON.parse(String(init.body)) : null });
      if (path === "/auth/v1/user") return authValid ? Response.json({ id, email: "fixture@example.test" }) : Response.json({ message: "invalid" }, { status: 401 });
      assert.equal(path, "/rest/v1/rpc/cms_has_access");
      assert.equal(headers.get("authorization"), `Bearer ${token}`);
      assert.deepEqual(JSON.parse(String(init?.body)), { p_project: "arnaud" });
      return rpcFailed ? Response.json({ message: "not installed" }, { status: 404 }) : Response.json(granted);
    };
    const request = new Request("https://site.example.test/api/admin/session", { headers: { Authorization: `Bearer ${token}` } });
    const fakeUser = { id, collection: "cms-users", _strategy: "supabase" };
    const args = { headers: request.headers, payload: { find: async () => ({ docs: [{ id, email: "fixture@example.test" }] }) } } as unknown as Parameters<typeof supabaseStrategy.authenticate>[0];
    assert.ok(await verifyToken(token));
    assert.ok(await authorizeAdmin(request));
    const legacyIdentity = await supabaseStrategy.authenticate(args);
    assert.equal(calls.some(call => call.path.includes("/rpc/")), false);

    process.env.CMS_ACCESS_MODE = "shadow"; granted = false;
    assert.ok(await verifyToken(token));
    assert.ok(await authorizeAdmin(request));
    process.env.SUPABASE_ADMIN_USER_IDS = "";
    granted = true;
    assert.equal(await verifyToken(token), null, "shadow must not grant a new member");

    process.env.CMS_ACCESS_MODE = "shared";
    const result = await supabaseStrategy.authenticate(args);
    assert.ok(result.user);
    assert.equal(isCmsUser(result.user), true);
    const otherBundle = await import(new URL("./auth.ts?alternate-server-bundle", import.meta.url).href);
    assert.equal(otherBundle.isCmsUser(result.user), true, "separate server module instances share the same weak request registry");
    assert.equal(isCmsUser(legacyIdentity.user), false, "a legacy authentication cannot be replayed as a shared grant");
    assert.equal(isCmsUser(fakeUser), false, "plain Payload user objects are not shared grants");
    assert.equal(isCmsUser({ ...result.user }), false, "serializing/replaying a user does not preserve the grant");
    assert.ok(await authorizeAdmin(request), "shared can grant independently of legacy allowlist");
    for (const value of [false, null, "true", { allowed: true }]) {
      granted = value;
      assert.equal(await verifyToken(token), null);
      assert.equal((await supabaseStrategy.authenticate(args)).user, null);
      await assert.rejects(authorizeAdmin(request), /cannot access/);
    }
    granted = true; rpcFailed = true;
    assert.equal(await verifyToken(token), null);
    rpcFailed = false; authValid = false;
    const before = calls.filter(call => call.path.includes("/rpc/")).length;
    assert.equal(await verifyToken(token), null);
    assert.equal(calls.filter(call => call.path.includes("/rpc/")).length, before, "unverified identities never query membership");
    authValid = true; process.env.CMS_ACCESS_MODE = "typo"; process.env.SUPABASE_ADMIN_USER_IDS = id;
    assert.equal(await verifyToken(token), null);
    assert.equal(isCmsUser(fakeUser), false);
    await assert.rejects(authorizeAdmin(request), /cannot access/);
  } finally { process.env = env; globalThis.fetch = fetch; console.warn = warn; }
});
