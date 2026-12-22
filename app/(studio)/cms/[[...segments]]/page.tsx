import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Login, Logout } from "@/components/cms/SessionViews";
import Studio from "@/components/cms/Studio";
import CmsPreview from "@/components/previews/CmsPreview";
import { accessToken, cmsEnabled, verifyToken } from "@/lib/cms/session";
import { siteExpansionEnabled } from "@/lib/cms/site-access";
import { sharedMediaEnabled } from "@/lib/cms/shared-media";

export const dynamic = "force-dynamic";
type Props = {
  params: Promise<{ segments?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function Page({ params, searchParams }: Props) {
  if (!cmsEnabled()) notFound();
  const { segments = [] } = await params;
  const view = segments.join("/");
  if (view === "logout" || view === "logout-inactivity") return <Logout />;
  const user = await verifyToken(accessToken(await headers()));
  if (view === "login") {
    if (user) redirect("/cms");
    return <Login />;
  }
  if (!user) redirect("/cms/login");
  const expansion = siteExpansionEnabled();
  if (view === "preview" || view === "project-preview" || view === "video-page-preview") {
    if (!expansion && view !== "preview") notFound();
    return <CmsPreview view={view} query={await searchParams} />;
  }
  return <Studio segments={segments} expansion={expansion} sharedMedia={sharedMediaEnabled()} email={user.email} userId={user.id} expiresAt={user.exp} />;
}
