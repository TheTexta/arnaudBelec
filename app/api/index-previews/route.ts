import { loadIndexPreviews } from "@/lib/site/index-previews";
import { getPublicSiteSettings } from "@/lib/site/public";

// The Index only needs image URLs. Keep publication decisions request-local.
export async function GET() {
  const previews = await loadIndexPreviews(await getPublicSiteSettings());
  return Response.json(previews, { headers: { "Cache-Control": "no-store" } });
}
