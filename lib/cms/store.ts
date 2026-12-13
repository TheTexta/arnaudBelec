import "server-only";
import { getPool, CmsError } from "./database";
import { validateDocument } from "./rules";
import { queueFirstPublication } from "../newsletter/queue";
import { createDocumentStore } from "./store-core";

const store = createDocumentStore({ getPool, CmsError, validateDocument, queueFirstPublication });
export const readDocuments = store.readDocuments;
export const readHistory = store.readHistory;
export const writeDocument = store.writeDocument;
