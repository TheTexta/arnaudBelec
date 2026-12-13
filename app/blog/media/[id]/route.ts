import { serveMediaById } from "@/lib/cms/media";

export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return serveMediaById(request, id);
}
