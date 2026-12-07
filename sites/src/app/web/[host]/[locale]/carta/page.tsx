import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCarta, getPublishedSite } from "@/lib/chefchek-public-api";
import { messagesFor } from "@/messages";
import { SiteCarta } from "@/templates";

/** En caché como la portada; el backend la regenera al guardar la carta o al llegar precios del TPV. */
export const revalidate = 300;

export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ host: string; locale: string }> };

async function loadSite({ params }: Props) {
  const { host, locale } = await params;
  const domain = decodeURIComponent(host);
  const site = await getPublishedSite(domain);
  if (!site || !site.locales.includes(locale) || !site.sections.carta) notFound();
  return { site, locale, domain };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { site, locale } = await loadSite(props);
  return { title: `${messagesFor(locale).sections.carta} · ${site.restaurantName}` };
}

export default async function SiteCartaPage(props: Props) {
  const { site, locale, domain } = await loadSite(props);
  const carta = await getCarta(domain);
  return <SiteCarta site={site} locale={locale} linkQuery="" isPreview={false} carta={carta} />;
}
