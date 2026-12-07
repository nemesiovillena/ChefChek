import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublishedSite } from "@/lib/chefchek-public-api";
import { SiteHome } from "@/templates";

/** Página guardada en caché; el backend la regenera al guardar (ver api/revalidate). */
export const revalidate = 300;

/** Ninguna página se genera al compilar: cada una se crea en la primera visita y queda en caché. */
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ host: string; locale: string }> };

async function loadSite({ params }: Props) {
  const { host, locale } = await params;
  const site = await getPublishedSite(decodeURIComponent(host));
  if (!site || !site.locales.includes(locale)) notFound();
  return { site, locale };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { site } = await loadSite(props);
  return { title: site.restaurantName };
}

export default async function SiteHomePage(props: Props) {
  const { site, locale } = await loadSite(props);
  return <SiteHome site={site} locale={locale} linkQuery="" isPreview={false} />;
}
