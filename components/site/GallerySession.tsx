"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { Selection } from "@/lib/gallery/model";
import type { Song } from "@/lib/gallery/song";
import type { PhotoMode } from "@/lib/photographs/presentation";

export type Position = {
  current?: Selection;
  song?: Song;
  print?: { src: string; aspect: number };
  variant?: string;
  remembered?: Partial<Record<PhotoMode, string>>;
  trail?: Selection[];
};
const GalleryContext = createContext<{ position: Position; save: (p: Position) => void }>({
  position: {},
  save: () => {},
});
export const useGallerySession = () => useContext(GalleryContext);
// Only the exposed photographs and stepper are interactive in the modal.
export const IndexGallery = createContext<{
  row: HTMLDivElement;
  controls: HTMLDivElement;
  dismiss: () => void;
} | null>(null);
export function GallerySession({ children }: { children: ReactNode }) {
  const [position, save] = useState<Position>({});
  return <GalleryContext.Provider value={{ position, save }}>{children}</GalleryContext.Provider>;
}
