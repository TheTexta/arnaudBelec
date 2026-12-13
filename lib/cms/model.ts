export const kinds = ["posts", "videos", "fashion-projects", "site-settings"] as const;
export type Kind = typeof kinds[number];
export type Doc = Record<string, unknown>;
export type Command = {
  action: "save" | "autosave" | "publish" | "unpublish" | "restore" | "delete";
  id?: string;
  revision: number;
  data?: Doc;
  versionId?: string;
  confirmationTitle?: string;
};
