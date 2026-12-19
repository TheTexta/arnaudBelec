"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { PublicMedia } from "@/lib/site/types";
import { PublicAudioProvider } from "@/components/site-audio/PublicAudioProvider";
import { GallerySession } from "./GallerySession";
import { MotionConfig } from "motion/react";
import { PortfolioCursor } from "./PortfolioCursor";
import { SiteShell } from "./SiteShell";

export function SiteAudioRoot({ track, children }: { track: PublicMedia | null; children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return children;
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.46, ease: [0.22, 0.73, 0.18, 1] }}>
      <PortfolioCursor />
      <PublicAudioProvider track={track}><GallerySession><SiteShell>{children}</SiteShell></GallerySession></PublicAudioProvider>
    </MotionConfig>
  );
}
