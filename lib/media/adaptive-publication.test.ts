import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createPublicationAuthority } from "./publication-authority";
import { readAdaptiveMedia, readAdaptiveVideo, type AdaptiveDatabase } from "./adaptive-publication";

const videoId = "12345678-1234-4234-8234-123456789abc", mediaId = "22345678-1234-4234-8234-123456789abc";
test("actual SELECTs use the existing main/reference/object-key columns and never grant from drafts, retained films or another relation path", async t => {
  // In-memory synthetic subset of the existing migrations, not a schema change,
  // external Postgres service, import, original read or publication operation.
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`
    CREATE SCHEMA arnaud_cms;
    CREATE TABLE arnaud_cms.media (id uuid PRIMARY KEY, filename varchar, mime_type varchar, filesize numeric,
      verified boolean, sha256 varchar, prefix varchar, _objectkey varchar, upload_identity varchar);
    CREATE TABLE arnaud_cms.videos (id uuid PRIMARY KEY, _status varchar, video_source varchar, film_id uuid, edit_revision numeric);
    CREATE TABLE arnaud_cms.videos_rels (parent_id uuid, path varchar, media_id uuid);
    CREATE TABLE arnaud_cms._videos_v (parent_id uuid, version__status varchar, version_video_source varchar, version_film_id uuid);
  `);
  await pg.query(`INSERT INTO arnaud_cms.media VALUES ($1, $2, 'video/mp4', 1234, true, $3, 'journal-native', $4, $5)`,
    [mediaId, `${mediaId}.mp4`, "a".repeat(64), `large-originals/${mediaId}`, mediaId]);
  await pg.query(`INSERT INTO arnaud_cms.videos VALUES ($1, 'published', 'upload', $2, 3)`, [videoId, mediaId]);
  await pg.query(`INSERT INTO arnaud_cms.videos_rels VALUES ($1, 'mediaReferences', $2)`, [videoId, mediaId]);
  await pg.query(`INSERT INTO arnaud_cms._videos_v VALUES ($1, 'draft', 'youtube', NULL)`, [videoId]);
  const database = { query: (query: { text: string; values: unknown[] }) => pg.query(query.text, query.values) } as unknown as AdaptiveDatabase;
  const authority = createPublicationAuthority({ database, enabled: () => true });
  const read = () => authority.readCurrentPublication({ videoId, mediaId });
  const accepted = await read();
  assert.ok(accepted, "private draft must not replace published MAIN");
  assert.equal(accepted.snapshot.video.editRevision, 3);
  assert.equal(accepted.snapshot.media.filesize, 1234);
  assert.equal(accepted.snapshot.media._objectKey, `large-originals/${mediaId}`);
  await pg.query(`UPDATE arnaud_cms.videos_rels SET path = 'gallery'`);
  assert.equal(await read(), null, "retained film/other relationship is not a mediaReferences grant");
  await pg.query(`UPDATE arnaud_cms.videos_rels SET path = 'mediaReferences'`);
  await pg.query(`UPDATE arnaud_cms.videos SET video_source = 'youtube'`);
  assert.equal(await read(), null, "indexed but inactive retained upload cannot grant");
  await pg.query(`UPDATE arnaud_cms.videos SET video_source = NULL`);
  assert.ok(await read(), "legacy uploaded source remains compatible");
  await pg.query(`UPDATE arnaud_cms.media SET verified = false`);
  assert.equal(await read(), null);
  await pg.query(`UPDATE arnaud_cms.media SET verified = true`);
  await pg.query(`UPDATE arnaud_cms.videos SET _status = 'draft'`);
  await pg.query(`UPDATE arnaud_cms._videos_v SET version__status = 'published', version_video_source = 'upload', version_film_id = $1`, [mediaId]);
  assert.equal(await read(), null, "published history is not current publication");
  await pg.query(`UPDATE arnaud_cms.videos SET _status = 'published', edit_revision = 3.00000000000000001`);
  assert.equal(await read(), null, "numeric fractions must not round into an integer revision");
  await pg.query(`UPDATE arnaud_cms.videos SET edit_revision = 3`);
  await pg.query(`UPDATE arnaud_cms.media SET filesize = 1234.00000000000000001`);
  assert.equal(await read(), null, "numeric fractions must not round into an integer byte count");
  assert.equal((await readAdaptiveVideo(database, videoId, AbortSignal.timeout(1000)))?.referenced, true);
  assert.equal(typeof (await readAdaptiveMedia(database, mediaId, AbortSignal.timeout(1000)))?.filesize, "string");
});
