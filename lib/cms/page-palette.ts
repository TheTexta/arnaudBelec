export { validatePagePalette } from "../site/page-palette";

export function mergePagePalette(original: unknown, next: unknown) {
  if (next === null) return null;
  return { ...(original && typeof original === "object" ? original : {}), ...(next && typeof next === "object" ? next : {}) };
}
