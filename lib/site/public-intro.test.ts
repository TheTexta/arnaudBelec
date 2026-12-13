import assert from "node:assert/strict";
import { test } from "node:test";
import { withPublicIntro } from "./public-intro";
import { defaultSiteSettings } from "./types";

const outage = Object.assign(new Error("connection lost"), { code: "ECONNRESET" });
const published = {
  ...defaultSiteSettings, intro: "Public introduction", featuredPhotoId: "old",
  newsletterEnabled: true, socialLinks: [{ label: "Link", url: "https://example.org" }],
};

test("outage fallback retains only public prose, without extending the original deadline", async () => {
  let time = 0;
  const read = withPublicIntro(async () => { if (time) throw outage; return published; }, () => time);
  assert.equal(await read(), published);
  time = 299_999;
  assert.deepEqual(await read(), { ...defaultSiteSettings, intro: published.intro, contactEmail: "" });
  time++;
  await assert.rejects(read(), outage);
});

test("withdrawal and access errors invalidate the introduction", async () => {
  for (const denial of [null, Object.assign(new Error("forbidden"), { code: "42501" })]) {
    let result: typeof published | Error | null = published;
    const read = withPublicIntro(async () => { if (result instanceof Error) throw result; return result; });
    await read();
    result = denial;
    if (denial) await assert.rejects(read(), denial);
    else assert.deepEqual(await read(), defaultSiteSettings);
    result = outage;
    await assert.rejects(read(), outage);
  }
});
