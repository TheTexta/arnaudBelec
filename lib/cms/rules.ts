import type { PoolClient } from "pg";
import { CmsError } from "./database";
import type { Doc, Kind } from "./model";
import { validatePost } from "./posts";
import { validateProject } from "./projects";
import { validateSettings } from "./site-settings";

/** The store supplies a full merged document and owns access/concurrency metadata. */
export async function validateDocument(db: PoolClient, kind: Kind, data: Doc, publishing: boolean): Promise<Doc> {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new CmsError("Supply a complete content document.", 400);
  if (kind === "posts") return validatePost(db, data, publishing);
  if (kind === "videos" || kind === "fashion-projects") return validateProject(db, kind, data, publishing);
  if (kind === "site-settings") return validateSettings(db, data, publishing);
  throw new CmsError("Select a supported content kind.", 400);
}
