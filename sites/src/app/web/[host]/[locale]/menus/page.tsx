import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getMenus, getPublishedSite } from "@/lib/chefchek-public-api";
import { messagesFor } from "@/messages";
import { SiteMenus } from "@/templates";

/** En caché como la carta; el backend la regenera al guardar un menú o al llegar precios del TPV. */
export const revalidate = 300;

export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ host: string; locale: string }> };

async function loadSite({ params }: Props) {
  const { host, locale } = await params;
  const domain = decodeURIComponent(host);
  const site = await getPublishedSite(domain);
  if (!site || !site.locales.includes(locale) || !site.sections.menus) notFound();
  return { site, locale, domain };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { site, locale } = await loadSite(props);
  return { title: `${messagesFor(locale).sections.menus} · ${site.restaurantName}` };
}

export default async function SiteMenusPage(props: Props) {
  const { site, locale, domain } = await loadSite(props);
  const menus = await getMenus(domain);
  return <SiteMenus site={site} locale={locale} linkQuery="" isPreview={false} menus={menus} />;
}
