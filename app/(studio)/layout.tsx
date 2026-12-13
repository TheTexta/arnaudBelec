import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { nonPhotoFonts } from "@/app/non-photo-fonts";
import { cmsEnabled } from "@/lib/cms/session";
import "@/app/globals.css";
import "@/app/site-font.css";
import "@/app/blog/blog.css";
import "@/lib/shared-cms/workspace.css";
import "@/components/cms/cms.css";

export const metadata: Metadata = { title: "Admin — Arnaud Belec", robots: { index: false, follow: false } };
export const viewport: Viewport = { interactiveWidget: "resizes-content" };

export default function CmsLayout({ children }: { children: React.ReactNode }) {
  if (!cmsEnabled()) notFound();
  return <html lang="en" className={nonPhotoFonts}><body>{children}</body></html>;
}
