import { CmsError } from "./database";
import type { Command, Doc, Kind } from "./model";

export function documentId(kind: Kind, value: unknown): string {
  if (kind === "site-settings" && value === kind) return kind;
  return uuid(value);
}

export function uuid(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    throw new CmsError("Invalid record ID.", 400);
  }
  return value;
}

// Only editorial fields cross this boundary. In particular a client cannot set
// publication state, first-publication dates, a version owner or media grants.
const story = ["title", "slug", "excerpt", "body"];
const project = [...story, "cover", "film", "sharedFilm", "gallery", "turntableFrames", "credits", "year"];
const fields: Record<Kind, string[]> = {
  posts: [...story, "palette"],
  videos: [...project, "videoSource", "youtubeUrl"],
  "fashion-projects": [...project, "palette"],
  "site-settings": ["homepage", "videoPage", "intro", "contactEmail", "socialLinks", "featuredPhotoId",
    "ambientAudio", "colourPhotoIds", "monochromePhotoIds", "newsletterEnabled"],
};

export function parseCommand(kind: Kind, input: Doc): Command {
  const { action, revision, data, confirmationTitle } = input;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    throw new CmsError("Reload this document before saving.", 409);
  }
  const id = input.id == null ? undefined : documentId(kind, input.id);
  if (!id && kind !== "site-settings" && (revision !== 0 || action === "delete" || action === "restore" || action === "unpublish")) {
    throw new CmsError("Choose a saved document.", 400);
  }
  switch (action) {
    case "save":
    case "autosave":
    case "publish": {
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new CmsError("Supply the document to save.", 400);
      const updates = Object.fromEntries(Object.entries(data).filter(([key]) => fields[kind].includes(key)));
      return { id, revision, action, data: updates };
    }
    case "restore":
      return { id, revision, action, versionId: uuid(input.versionId) };
    case "unpublish":
      return { id, revision, action };
    case "delete":
      if (kind !== "posts" || typeof confirmationTitle !== "string" || !confirmationTitle.trim()) {
        throw new CmsError("Confirm the saved post title.", 400);
      }
      return { id, revision, action, confirmationTitle };
    default:
      throw new CmsError("Unknown editor action.", 400);
  }
}
