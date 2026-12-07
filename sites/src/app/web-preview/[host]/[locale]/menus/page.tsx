import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getMenus, getPreviewSite } from "@/lib/chefchek-public-api";
import { SiteMenus } from "@/templates";

/** Vista previa de los menús: siempre al momento y fuera de buscadores. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

type Props = {
  params: Promise<{ host: string; locale: string }>;
  searchParams: Promise<{ preview?: string }>;
};

export default async function SiteMenusPreviewPage({ params, searchParams }: Props) {
  const { host, locale } = await params;
  const { preview = "" } = await searchParams;
  const domain = decodeURIComponent(host);
  const site = await getPreviewSite(domain, preview);
  if (!site || !site.locales.includes(locale) || !site.sections.menus) notFound();
  const menus = await getMenus(domain, preview);
  const linkQuery = `?preview=${encodeURIComponent(preview)}`;
  return <SiteMenus site={site} locale={locale} linkQuery={linkQuery} isPreview menus={menus} preview={preview} />;
}
