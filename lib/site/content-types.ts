// The saved Lexical JSON format is an application contract, not an editor dependency.
export type RichTextNode = {
  type: string;
  version: number;
  children?: RichTextNode[];
  [key: string]: unknown;
};

export type RichTextBody = {
  root: {
    type: string;
    children: RichTextNode[];
    direction: "ltr" | "rtl" | null;
    format: "left" | "start" | "center" | "right" | "end" | "justify" | "";
    indent: number;
    version: number;
  };
  [key: string]: unknown;
};
