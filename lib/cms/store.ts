import "server-only";
import { getPool, CmsError } from "./database";
import { validateDocument } from "./rules";
import { queueFirstPublication } from "../newsletter/queue";
import { createDocumentStore } from "./store-core";
import { checkSharedDraft, hasPendingSharedMedia, sharedMediaEnabled, stageSharedMedia, syncSharedMedia } from "./shared-media";
import type { Command, Kind } from "./model";

const store = createDocumentStore({
  getPool, CmsError, validateDocument, queueFirstPublication,
  sharedMedia: { enabled: sharedMediaEnabled, checkDraft: checkSharedDraft, stage: stageSharedMedia, pending: hasPendingSharedMedia },
});
export const readDocuments = store.readDocuments;
export const readHistory = store.readHistory;

export async function writeDocument(kind: Kind, command: Command) {
  const doc = await store.writeDocument(kind, command);
  if (doc?.sharedMediaPending && kind !== "site-settings" && (command.action === "publish" || command.action === "unpublish")) {
    doc.sharedMediaPending = await syncSharedMedia(kind, String(doc.id)).catch(() => true);
  }
  return doc;
}
