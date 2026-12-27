import { notFound, redirect } from "next/navigation";
import { loadPublicPhotographs } from "@/lib/supabase-public";
import { galleryLink } from "@/lib/gallery/model";

type PhotoPageProps = {
  params: Promise<{ filename: string }>;
};

// Newly published photographs should be reachable without rebuilding the site.
export const dynamic = "force-dynamic";

export default async function PhotoPage({ params }: PhotoPageProps) {
  const { filename: segment } = await params;
  let filename: string;
  try {
    filename = decodeURIComponent(segment);
  } catch {
    notFound();
  }
  const photograph = (await loadPublicPhotographs()).find((item) => item.filename === filename);
  if (!photograph) notFound();
  redirect(galleryLink({ id: photograph.id, mode: "all" }));
}
