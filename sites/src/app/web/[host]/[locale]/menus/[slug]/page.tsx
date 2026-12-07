import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getMenu, getPublishedSite } from "@/lib/chefchek-public-api";
import { SiteMenu } from "@/templates";
import { localized } from "@/templates/menu-text";

export const revalidate = 300;

export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ host: string; locale: string; slug: string }> };

async function load({ params }: Props) {
  const { host, locale, slug } = await params;
  const domain = decodeURIComponent(host);
  const site = await getPublishedSite(domain);
  if (!site || !site.locales.includes(locale) || !site.sections.menus) notFound();
  const menu = await getMenu(domain, slug);
  if (!menu) notFound();
  return { site, locale, menu };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { site, locale, menu } = await load(props);
  return {
    title: `${localized(menu.translations, locale, "name", menu.name)} · ${site.restaurantName}`,
    // Los menús de un grupo con contraseña no salen en buscadores.
    ...(menu.private ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function SiteMenuPage(props: Props) {
  const { site, locale, menu } = await load(props);
  return <SiteMenu site={site} locale={locale} linkQuery="" isPreview={false} menu={menu} />;
}
