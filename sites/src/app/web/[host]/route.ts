import { getPublishedSite } from "@/lib/chefchek-public-api";
import { redirectToDefaultLocale } from "@/lib/site-root-redirect";

export async function GET(request: Request, ctx: { params: Promise<{ host: string }> }) {
  const { host } = await ctx.params;
  return redirectToDefaultLocale(await getPublishedSite(decodeURIComponent(host)), request);
}
