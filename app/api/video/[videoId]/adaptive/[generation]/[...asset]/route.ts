import { serveAdaptive } from "@/lib/media/adaptive-server";
import type { AdaptiveParams } from "@/lib/media/adaptive-delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<AdaptiveParams> };

export async function GET(request: Request, context: Context) {
  return serveAdaptive(request, await context.params);
}

export async function HEAD(request: Request, context: Context) {
  return serveAdaptive(request, await context.params);
}
