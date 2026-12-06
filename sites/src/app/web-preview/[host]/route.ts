import { getPreviewSite } from "@/lib/chefchek-public-api";
import { redirectToDefaultLocale } from "@/lib/site-root-redirect";

export async function GET(request: Request, ctx: { params: Promise<{ host: string }> }) {
  const { host } = await ctx.params;
  const token = new URL(request.url).searchParams.get("preview") ?? "";
  return redirectToDefaultLocale(await getPreviewSite(decodeURIComponent(host), token), request);
}
