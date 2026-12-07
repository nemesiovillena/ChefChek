import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getMenu, getPreviewSite } from "@/lib/chefchek-public-api";
import { SiteMenu } from "@/templates";

/** Vista previa de un menú: siempre al momento y fuera de buscadores. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

type Props = {
  params: Promise<{ host: string; locale: string; slug: string }>;
  searchParams: Promise<{ preview?: string }>;
};

export default async function SiteMenuPreviewPage({ params, searchParams }: Props) {
  const { host, locale, slug } = await params;
  const { preview = "" } = await searchParams;
  const domain = decodeURIComponent(host);
  const site = await getPreviewSite(domain, preview);
  if (!site || !site.locales.includes(locale) || !site.sections.menus) notFound();
  const menu = await getMenu(domain, slug, preview);
  if (!menu) notFound();
  const linkQuery = `?preview=${encodeURIComponent(preview)}`;
  return <SiteMenu site={site} locale={locale} linkQuery={linkQuery} isPreview menu={menu} />;
}
