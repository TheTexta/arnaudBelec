import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Client } from "pg";
import { S3Client } from "@aws-sdk/client-s3";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { lexicalEditor, UploadFeature } from "@payloadcms/richtext-lexical";
import { buildConfig, createLocalReq, getPayload, handleEndpoints, restoreVersionOperation, ValidationError, type CollectionSlug, type GlobalSlug, type PayloadRequest } from "payload";
import { Videos, FashionProjects } from "./projects";
import { SiteSettings, restoreSiteSettingsVersion } from "./site-settings";
import { Media, journalStorage } from "./media";
import { Posts } from "./posts";
import { toPublicSiteSettings } from "../site/public";
import { parseAdaptivePilotInput } from "../media/adaptive-pilot";
import { createPublicationAuthority } from "../media/publication-authority";
import { supabaseStrategy } from "./auth";

const body = (text: string) => ({ root: { type: "root", direction: null, format: "", indent: 0, version: 1, children: [{ type: "paragraph", version: 1, direction: null, format: "", indent: 0, children: [{ type: "text", version: 1, text, format: 0, detail: 0, mode: "normal", style: "" }] }] } });

test("isolated native projects/settings keep publication, private autosaves/restores and media references atomic", { timeout: 90000 }, async t => {
  const env = { ...process.env };
  // Optional PATCH regression uses a separately created, disposable PG17
  // database. Accept only a port, never a connection string/host/credentials.
  const port = process.env.ARNAUD_MEDIA_PATCH_PG_PORT;
  if (port && (!/^\d{4,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)) throw new Error("Use a disposable loopback PG17 port.");
  const pg = port ? null : await PGlite.create();
  const server = pg ? new PGLiteSocketServer({ db: pg, port: 0, host: "127.0.0.1", maxConnections: 5 }) : null;
  await server?.start();
  const connectionString = port ? `postgresql://postgres:postgres@127.0.0.1:${port}/arnaud_media_patch_fixture` : `postgresql://postgres:postgres@${server!.getServerConn()}/postgres`;
  if (port) {
    const probe = new Client({ connectionString, connectionTimeoutMillis: 3000, query_timeout: 3000 });
    try {
      await probe.connect();
      const { rows: [state] } = await probe.query("select current_database() as name, current_setting('server_version_num')::int as version, exists(select 1 from pg_namespace where nspname = 'arnaud_cms') as populated");
      assert.equal(state.name, "arnaud_media_patch_fixture");
      assert.ok(state.version >= 170000 && state.version < 180000, "PATCH rehearsal requires PostgreSQL 17");
      assert.equal(state.populated, false, "Never push schema into an existing fixture/application database");
    } finally { await probe.end(); }
  }
  Object.assign(process.env, { ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", SUPABASE_ADMIN_USER_IDS: "32345678-1234-4234-8234-123456789abc", DISABLE_PAYLOAD_HMR: "true" });
  let payload: Awaited<ReturnType<typeof getPayload>> | undefined;
  let fixtureUser: PayloadRequest["user"] | null = null;
  try {
    // Schema push is deliberately confined to this fresh in-memory database.
    // No repository config, migration files, .env or production endpoints load.
    payload = await getPayload({ config: buildConfig({
      secret: "isolated-site-expansion-test-secret-only", telemetry: false,
      typescript: { autoGenerate: false }, graphQL: { disable: true },
      admin: { user: "cms-users" },
      collections: [{ slug: "cms-users", auth: { disableLocalStrategy: true, strategies: [{ name: "supabase", authenticate: async args => args.headers.get("authorization") === "Bearer isolated-fixture" ? { user: fixtureUser } : supabaseStrategy.authenticate(args) }] }, fields: [{ name: "email", type: "email" }] }, Posts, Media, ...[Videos, FashionProjects].map(config => ({ ...config, lockDocuments: { duration: 300 } }))],
      globals: [{ ...SiteSettings, lockDocuments: { duration: 300 } }],
      plugins: journalStorage(Boolean(port), { NODE_ENV: "test", R2_ACCOUNT_ID: "a".repeat(32), R2_ACCESS_KEY_ID: "synthetic-only", R2_SECRET_ACCESS_KEY: "synthetic-only", ARNAUD_BLOG_UPLOADS_ENABLED: "false" }),
      editor: lexicalEditor({ features: ({ defaultFeatures }) => [...defaultFeatures.filter(feature => feature.key !== "upload"), UploadFeature({ enabledCollections: ["media"] })] }),
      db: postgresAdapter({ pool: { connectionString, max: 3, ...(port ? { connectionTimeoutMillis: 3000, statement_timeout: 5000, query_timeout: 7000 } : {}) }, schemaName: "arnaud_cms", idType: "uuid", push: true }),
    }) });
    const cms = payload;
    (cms.db.pool as unknown as { _clients: { release: () => void }[] })._clients[0].release();
    const identity = await cms.create({ collection: "cms-users", data: { email: "fixture@example.test" } });
    process.env.SUPABASE_ADMIN_USER_IDS = identity.id;
    const user = { ...identity, collection: "cms-users" as const, _strategy: "supabase" };
    fixtureUser = user;
    const image = await cms.db.create({ collection: "media", data: { filename: "fixture.png", mimeType: "image/png", verified: true, sha256: "a".repeat(64), uploadIdentity: "fixture.png", alt: "Fixture image" } });
    const otherImage = await cms.db.create({ collection: "media", data: { filename: "private.png", mimeType: "image/png", verified: true, sha256: "b".repeat(64), uploadIdentity: "private.png", alt: "Private image" } });
    const audio = await cms.db.create({ collection: "media", data: { filename: "fixture.mp3", mimeType: "audio/mpeg", verified: true, sha256: "c".repeat(64), uploadIdentity: "fixture.mp3" } });
    await t.test("fileless Media PATCH preserves immutable identity and denies revoked legacy/shared users with a three-connection pool", { timeout: 15000, skip: !port && "Set ARNAUD_MEDIA_PATCH_PG_PORT for a fresh disposable loopback PG17 database; PGlite serializes nested cross-connection transaction reads." }, async patch => {
      const previousEnv = { ...process.env }, previousFetch = globalThis.fetch;
      const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aYVQAAAAASUVORK5CYII=", "base64");
      const digest = createHash("sha256").update(bytes).digest("hex");
      const uploadId = "62345678-1234-4234-8234-123456789abc";
      const item = await cms.db.create({ collection: "media", data: {
        filename: "synthetic-metadata.png", mimeType: "image/png", filesize: bytes.length, width: 1, height: 1,
        verified: true, sha256: digest, prefix: "journal-native", _objectKey: uploadId, uploadIdentity: uploadId,
        alt: "Original synthetic description", caption: "Original synthetic caption",
      } });
      const token = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url")}.synthetic`;
      let membership = true, membershipReads = 0;
      const storage = patch.mock.method(S3Client.prototype, "send", async () => { throw new Error("Fileless metadata PATCH must not read or write storage."); });
      Object.assign(process.env, { SUPABASE_URL: "https://auth.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-only", ARNAUD_CMS_ORIGIN: "http://localhost:3105" });
      globalThis.fetch = async (input, init) => {
        const path = new URL(String(input)).pathname;
        assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${token}`);
        if (path === "/auth/v1/user") return Response.json({ id: identity.id, email: identity.email });
        assert.equal(path, "/rest/v1/rpc/cms_has_access", "metadata PATCH must not fetch any media or external service");
        assert.deepEqual(JSON.parse(String(init?.body)), { p_project: "arnaud" });
        membershipReads++;
        return Response.json(membership);
      };
      const read = () => cms.findByID({ collection: "media", id: item.id, depth: 0, showHiddenFields: true, overrideAccess: true });
      const immutable = (record: unknown) => {
        const value = record as Record<string, unknown>;
        return Object.fromEntries(["id", "filename", "mimeType", "filesize", "width", "height", "verified", "sha256", "prefix", "_objectKey", "uploadIdentity", "createdAt"].map(key => [key, value[key]]));
      };
      const original = immutable(await read());
      const path = `/api/media/${item.id}`;
      const request = (data: Record<string, unknown>, authenticated = true) => handleEndpoints({
        config: cms.config, path, request: new Request(`http://localhost:3105${path}`, {
          method: "PATCH", headers: { "Content-Type": "application/json", Origin: "http://localhost:3105", ...(authenticated ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(data),
        }),
      });
      try {
        assert.equal(cms.db.pool.options.max, 3);
        for (const mode of ["legacy", "shared"]) await patch.test(mode, async () => {
          process.env.CMS_ACCESS_MODE = mode; process.env.SUPABASE_ADMIN_USER_IDS = identity.id; membership = true;
          const response = await request({ title: "Unsupported display title", alt: `${mode} description`, caption: `${mode} caption` });
          assert.equal(response.status, 200, await response.clone().text());
          const saved = await read();
          assert.equal(saved.alt, `${mode} description`); assert.equal(saved.caption, `${mode} caption`);
          assert.equal("title" in saved, false, "Media has no title field; its filename remains the display title");
          assert.deepEqual(immutable(saved), original);
          const forged = await request({
            title: "Renamed original", filename: "forged.mp4", mimeType: "video/mp4", filesize: 999, width: 999, height: 999,
            verified: false, sha256: "b".repeat(64), prefix: "foreign", _objectKey: "foreign-object", uploadIdentity: "foreign-identity",
          });
          assert.equal(forged.status, 200, await forged.clone().text());
          const afterForgery = await read();
          assert.deepEqual(immutable(afterForgery), original);
          assert.equal(afterForgery.alt, saved.alt); assert.equal(afterForgery.caption, saved.caption);
          if (mode === "legacy") process.env.SUPABASE_ADMIN_USER_IDS = "";
          else membership = false; // Keep legacy allowlist present: it cannot bypass shared revocation.
          assert.equal((await request({ alt: "Revoked edit", caption: "Revoked caption" })).status, 403);
          assert.deepEqual(await read(), afterForgery, "revocation must not update descriptive or immutable data");
          assert.equal((await request({ caption: "Anonymous edit" }, false)).status, 403);
          assert.equal(createHash("sha256").update(bytes).digest("hex"), digest);
          if (mode === "legacy") assert.equal(membershipReads, 0);
          else assert.ok(membershipReads >= 3, "shared mode must recheck membership for each authenticated PATCH");
        });
        assert.equal(storage.mock.callCount(), 0, "descriptive edits must not perform original reads or writes");
      } finally { process.env = previousEnv; globalThis.fetch = previousFetch; }
    });
    for (const collection of ["videos", "fashion-projects"].map(slug => slug as CollectionSlug)) {
      let project = await cms.create({ collection, draft: true, user, overrideAccess: false, data: { title: "Private" } as never }) as unknown as Record<string, unknown>;
      assert.equal(project.editRevision, 1);
      assert.equal((await cms.find({ collection, overrideAccess: false })).totalDocs, 0);
      await assert.rejects(cms.update({ collection, id: String(project.id), user, overrideAccess: false, data: { _status: "published", editRevision: project.editRevision } as never }), ValidationError);
      await assert.rejects(cms.update({ collection, id: String(project.id), user, overrideAccess: false, data: { _status: "published", film: image.id, editRevision: project.editRevision } as never }), ValidationError);
      project = await cms.update({ collection, id: String(project.id), user, overrideAccess: false, data: { _status: "published", slug: `${collection}-fixture`, cover: image.id, body: body("Public"), editRevision: project.editRevision } as never }) as unknown as Record<string, unknown>;
      const published = { ...project };
      assert.equal((await cms.find({ collection: "media", overrideAccess: false })).totalDocs, 1);
      project = await cms.update({ collection, id: String(project.id), draft: true, autosave: true, user, overrideAccess: false, data: { title: "Private autosave", cover: otherImage.id, editRevision: project.editRevision } as never }) as unknown as Record<string, unknown>;
      assert.equal((await cms.findByID({ collection, id: String(project.id), draft: true, overrideAccess: false }) as unknown as Record<string, unknown>).title, "Private");
      assert.deepEqual((await cms.find({ collection: "media", overrideAccess: false })).docs.map(item => item.id), [image.id]);
      await assert.rejects(cms.update({ collection, id: String(project.id), draft: true, user, overrideAccess: false, data: { title: "Stale", editRevision: published.editRevision } as never }), /another tab/);
      await assert.rejects(cms.update({ collection, id: String(project.id), draft: true, user, overrideAccess: false, data: { slug: "changed", editRevision: project.editRevision } as never }), ValidationError);
      const versions = await cms.findVersions({ collection, user, overrideAccess: false, sort: "createdAt" });
      const req = await createLocalReq({ user }, cms);
      const restored = await restoreVersionOperation({ collection: cms.collections[collection], id: versions.docs[0].id, draft: true, overrideAccess: false, req }) as unknown as Record<string, unknown>;
      assert.equal(restored._status, "draft");
      assert.equal(restored.slug, published.slug);
      assert.equal((await cms.findByID({ collection, id: String(project.id), depth: 0, overrideAccess: false }) as unknown as Record<string, unknown>).cover, image.id);
      await cms.update({ collection, id: String(project.id), user, overrideAccess: false, unpublishAllLocales: true, data: { _status: "draft" } as never });
      assert.equal((await cms.find({ collection: "media", overrideAccess: false })).totalDocs, 0);
    }
    const ordered = await cms.create({ collection: "fashion-projects" as CollectionSlug, user, overrideAccess: false, data: { title: "Ordered frames", _status: "published", turntableFrames: [otherImage.id, image.id] } as never });
    const orderedRead = await cms.findByID({ collection: "fashion-projects" as CollectionSlug, id: ordered.id, depth: 0, overrideAccess: false }) as unknown as Record<string, unknown>;
    assert.deepEqual(orderedRead.turntableFrames, [otherImage.id, image.id]);
    await cms.update({ collection: "fashion-projects" as CollectionSlug, id: ordered.id, user, overrideAccess: false, unpublishAllLocales: true, data: { _status: "draft" } as never });
    // Actual Payload endpoint, metadata projection and published-main semantics.
    // Direct DB fixture insertion represents an existing verified operator import;
    // no uploader, R2 object, master read, codec probe or processor is involved.
    const filmId = "22345678-1234-4234-8234-123456789abc";
    await cms.db.create({ collection: "media", customID: filmId, data: { filename: `${filmId}.mp4`, mimeType: "video/mp4", filesize: 1234, verified: true, sha256: "a".repeat(64), prefix: "journal-native", _objectKey: `large-originals/${filmId}`, uploadIdentity: filmId } });
    const filmProject = await cms.create({ collection: "videos", user, overrideAccess: false, data: { title: "Metadata fixture", slug: "metadata-fixture", editRevision: 0, videoSource: "upload", film: filmId, _status: "published" } });
    await cms.update({ collection: "videos", id: filmProject.id, user, overrideAccess: false, draft: true, data: { videoSource: "youtube", youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", editRevision: filmProject.editRevision } });
    const reviewPath = `/api/videos/${filmProject.id}/adaptive-review`;
    const reviewRequest = () => handleEndpoints({ config: cms.config, path: reviewPath, request: new Request(`http://localhost${reviewPath}`, { headers: { Authorization: "Bearer isolated-fixture" } }) });
    const privateReview = await handleEndpoints({ config: cms.config, path: reviewPath, request: new Request(`http://localhost${reviewPath}`) });
    assert.equal(privateReview.status, 403);
    const metadataResponse = await reviewRequest();
    assert.equal(metadataResponse.status, 200);
    const metadataReport = await metadataResponse.json();
    assert.equal(metadataReport.eligibleForMetadataReview, true);
    assert.equal(metadataReport.eligibleForDerivativeReview, false);
    assert.equal(parseAdaptivePilotInput(metadataReport.evidence).snapshot.video.videoSource, "upload", "a private YouTube draft cannot replace published evidence");
    assert.equal(metadataReport.evidence.snapshot.media._objectKey, `large-originals/${filmId}`);
    assert.equal(metadataResponse.headers.get("cache-control"), "private, no-store");
    const operatorAuthority = createPublicationAuthority({ cms, enabled: () => true });
    const liveEvidence = await operatorAuthority.readCurrentPublication({ videoId: filmProject.id, mediaId: filmId });
    assert.ok(liveEvidence, "actual anonymous main/Media and protected metadata queries must resolve the installed native layout");
    assert.equal(liveEvidence.snapshot.video.videoSource, "upload");
    assert.equal(liveEvidence.snapshot.media._objectKey, `large-originals/${filmId}`);
    await cms.update({ collection: "videos", id: filmProject.id, user, overrideAccess: false, unpublishAllLocales: true, data: { _status: "draft" } });
    assert.equal((await (await reviewRequest()).json()).eligibleForMetadataReview, false);
    assert.equal(await operatorAuthority.readCurrentPublication({ videoId: filmProject.id, mediaId: filmId }), null);
    const slug = "site-settings" as GlobalSlug;
    let settings = await cms.updateGlobal({ slug, draft: true, user, overrideAccess: false, data: { intro: "Private initial" } as never }) as unknown as Record<string, unknown>;
    assert.equal(settings.editRevision, 1);
    const firstVersion = (await cms.findGlobalVersions({ slug, user, overrideAccess: false })).docs[0];
    assert.equal((await cms.findGlobal({ slug, overrideAccess: false }) as unknown as Record<string, unknown>).intro, undefined);
    settings = await cms.updateGlobal({ slug, user, overrideAccess: false, data: { intro: "Public settings", _status: "published", editRevision: settings.editRevision, ambientAudio: audio.id } as never }) as unknown as Record<string, unknown>;
    assert.equal((await cms.find({ collection: "media", overrideAccess: false })).docs[0].id, audio.id);
    settings = await cms.updateGlobal({ slug, draft: true, user, overrideAccess: false, data: { intro: "Private settings", ambientAudio: null, editRevision: settings.editRevision } as never }) as unknown as Record<string, unknown>;
    await assert.rejects(cms.updateGlobal({ slug, user, overrideAccess: false, data: { _status: "published", editRevision: settings.editRevision, ambientAudio: image.id } as never }), ValidationError);
    await assert.rejects(cms.updateGlobal({ slug, user, overrideAccess: false, data: { _status: "published", editRevision: settings.editRevision, socialLinks: [{ label: "Unsafe", url: "javascript:alert(1)" }] } as never }), ValidationError);
    assert.equal((await cms.findGlobal({ slug, overrideAccess: false }) as unknown as Record<string, unknown>).intro, "Public settings");
    await assert.rejects(cms.findGlobal({ slug, draft: true, overrideAccess: false }), /drafts are private/);
    await assert.rejects(cms.updateGlobal({ slug, draft: true, user, overrideAccess: false, data: { intro: "Stale", editRevision: 1 } as never }), /another tab/);
    await assert.rejects(cms.restoreGlobalVersion({ slug, id: firstVersion.id, user, overrideAccess: false }), /private Site Settings restore endpoint/);
    const req = await createLocalReq({ user }, cms);
    const restored = await restoreSiteSettingsVersion(req, String(firstVersion.id)) as unknown as Record<string, unknown>;
    assert.equal(restored._status, "draft");
    assert.equal(restored.intro, "Private initial");
    assert.equal(restored.editRevision, Number(settings.editRevision) + 1);
    assert.equal((await cms.findGlobal({ slug, overrideAccess: false }) as unknown as Record<string, unknown>).intro, "Public settings");
    assert.equal((await cms.find({ collection: "media", overrideAccess: false })).docs[0].id, audio.id);
    const restorePath = `/api/globals/site-settings/versions/${firstVersion.id}`;
    const denied = await handleEndpoints({ config: cms.config, path: restorePath, request: new Request(`http://localhost${restorePath}`, { method: "POST" }) });
    assert.equal(denied.status, 403);
    const response = await handleEndpoints({ config: cms.config, path: restorePath, request: new Request(`http://localhost${restorePath}?draft=false`, { method: "POST", headers: { Authorization: "Bearer isolated-fixture" } }) });
    assert.equal(response.status, 200, await response.clone().text());
    const responseDoc = (await response.json()).doc;
    assert.equal(responseDoc._status, "draft");
    assert.equal((await cms.findGlobal({ slug, overrideAccess: false }) as unknown as Record<string, unknown>).intro, "Public settings");
    assert.equal((await cms.find({ collection: "media", overrideAccess: false })).docs[0].id, audio.id);
    await cms.updateGlobal({ slug, user, overrideAccess: false, unpublishAllLocales: true, data: { _status: "draft" } as never });
    assert.equal((await cms.find({ collection: "media", overrideAccess: false })).totalDocs, 0);

    // Homepage images become public through published settings, not their mere
    // presence in Media or an autosaved group. Palette and image changes commit together.
    const home = { palette: { fluidA: "#ff278f", fluidB: "#ffe52f", background: "#c8e6ff" }, photography: { source: "media", image: image.id } };
    settings = await cms.updateGlobal({ slug, user, overrideAccess: false, draft: true, data: { homepage: home, ambientAudio: null, editRevision: responseDoc.editRevision } as never }) as unknown as Record<string, unknown>;
    assert.equal((await cms.find({ collection: "media", overrideAccess: false })).totalDocs, 0);
    settings = await cms.updateGlobal({ slug, user, overrideAccess: false, data: { _status: "published", editRevision: settings.editRevision } as never }) as unknown as Record<string, unknown>;
    assert.deepEqual((await cms.find({ collection: "media", overrideAccess: false })).docs.map(item => item.id), [image.id]);
    const snapshot = (await cms.findGlobalVersions({ slug, user, overrideAccess: false, sort: "-createdAt" })).docs[0];
    settings = await cms.updateGlobal({ slug, user, overrideAccess: false, draft: true, data: { homepage: { palette: { fluidA: "#112233" }, photography: { source: "media", image: otherImage.id } }, editRevision: settings.editRevision } as never }) as unknown as Record<string, unknown>;
    let publicHome = toPublicSiteSettings(await cms.findGlobal({ slug, overrideAccess: false, depth: 1 }));
    assert.equal(publicHome.homepage.palette.fluidA, "#ff278f");
    assert.equal(publicHome.homepage.photography.image?.id, image.id);
    assert.deepEqual((await cms.find({ collection: "media", overrideAccess: false })).docs.map(item => item.id), [image.id]);
    await assert.rejects(cms.updateGlobal({ slug, user, overrideAccess: false, data: { _status: "published", homepage: { palette: { fluidA: "url(bad)" } }, editRevision: settings.editRevision } as never }), ValidationError);
    await assert.rejects(cms.updateGlobal({ slug, user, overrideAccess: false, data: { _status: "published", homepage: { photography: { source: "media", image: audio.id } }, editRevision: settings.editRevision } as never }), ValidationError);
    await assert.rejects(cms.updateGlobal({ slug, user, overrideAccess: false, data: { _status: "published", homepage: { photography: { source: "photograph", photographId: "not-a-photo" } }, editRevision: settings.editRevision } as never }), ValidationError);
    settings = await cms.updateGlobal({ slug, user, overrideAccess: false, data: { _status: "published", editRevision: settings.editRevision } as never }) as unknown as Record<string, unknown>;
    publicHome = toPublicSiteSettings(await cms.findGlobal({ slug, overrideAccess: false, depth: 1 }));
    assert.equal(publicHome.homepage.palette.fluidA, "#112233");
    assert.equal(publicHome.homepage.palette.fluidB, "#ffe52f", "A partial group edit retains the sibling palette role");
    assert.equal(publicHome.homepage.photography.image?.id, otherImage.id);
    assert.deepEqual((await cms.find({ collection: "media", overrideAccess: false })).docs.map(item => item.id), [otherImage.id]);
    await restoreSiteSettingsVersion(await createLocalReq({ user }, cms), String(snapshot.id));
    assert.equal(toPublicSiteSettings(await cms.findGlobal({ slug, overrideAccess: false, depth: 1 })).homepage.photography.image?.id, otherImage.id, "Restore remains private");
    await cms.updateGlobal({ slug, user, overrideAccess: false, unpublishAllLocales: true, data: { _status: "draft" } as never });
    assert.equal((await cms.find({ collection: "media", overrideAccess: false })).totalDocs, 0);
    delete process.env.ARNAUD_SITE_EXPANSION_ENABLED;
    assert.equal((await cms.find({ collection: "media", overrideAccess: false })).totalDocs, 0);
  } finally {
    if (payload) {
      await payload.destroy();
      await payload.db.pool.end();
    }
    await server?.stop();
    await pg?.close();
    process.env = env;
  }
});
