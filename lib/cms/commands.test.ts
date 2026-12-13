import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCommand } from "./commands";

test("clients cannot change publication metadata or forge references when saving", () => {
  const command = parseCommand("posts", { action: "save", revision: 0, data: {
    title: "Draft", _status: "published", mediaReferences: ["private"], firstPublishedAt: "now",
    id: "forged", editRevision: 7, ambientAudio: "private",
  } });
  assert.deepEqual(command.data, { title: "Draft" });
});

test("rejects missing review inputs and forbids deleting other kinds of records", () => {
  const id = "12345678-1234-4234-8234-123456789abc";
  const deletion = { action: "delete", id, revision: 3, confirmationTitle: "Private post" };
  for (const invalid of [{ id: null }, { revision: "3" }, { revision: -1 }, { confirmationTitle: " " }, { action: "restore" }]) {
    assert.throws(() => parseCommand("posts", { ...deletion, ...invalid }));
  }
  for (const kind of ["site-settings", "videos", "fashion-projects"] as const) {
    assert.throws(() => parseCommand(kind, deletion));
  }
  assert.deepEqual(parseCommand("posts", { ...deletion, data: { title: "Other" } }), deletion);
});
