import assert from "node:assert/strict";
import { test } from "node:test";
import { validateContent } from "../cms/content";
import { publicBody } from "../site/content";
import { sharedPlayback } from "./placements";

const id = "12345678-1234-4234-8234-123456789abc";
const nativeId = "32345678-1234-4234-8234-123456789abc";
const asset = { type: "upload", version: 3, value: id, relationTo: "shared-media", fields: { kind: "video" } };
const body = (...children: unknown[]) => ({ root: { type: "root", children } });

test("shared IDs stay separate from native grants and saved editor JSON cannot embed a capability", () => {
  const mixed = body(asset, { type: "upload", value: nativeId, relationTo: "media" });
  assert.deepEqual(validateContent(mixed), {
    mediaReferences: [nativeId], sharedSelections: [{ id, kind: "video" }], hasText: false,
  });
  assert.throws(() => validateContent(body({ ...asset, fields: { kind: "video", url: "https://preview.invalid/signed" } })));
  assert.throws(() => validateContent(body({ ...asset, value: { id, url: "https://preview.invalid/signed" } })));
  assert.equal(publicBody(mixed).root.children[0].value, null);
});

test("public projection accepts only a clean Arnaud public HLS path and drops preview-only data", () => {
  const record = { id, kind: "video", label: "An original" };
  const url = `https://film.invalid/public/arnaud/${id}/${nativeId}/master.m3u8`;
  assert.deepEqual(sharedPlayback({ ...record, url }, false), { ...record, url });
  assert.equal(sharedPlayback({ ...record, url: url.replace("/arnaud/", "/anya/") }, false), null);
  assert.equal(sharedPlayback({ ...record, url: `${url}?signature=secret` }, false), null);
  assert.equal(sharedPlayback({ ...record, url: url.replace("master.m3u8", "original.mp4") }, false), null);
  assert.equal(sharedPlayback({ ...record, private: true }, false), null);
  assert.deepEqual(sharedPlayback({ ...record, private: true, url: `${url}?signature=secret` }, true), { ...record, private: true });
});
