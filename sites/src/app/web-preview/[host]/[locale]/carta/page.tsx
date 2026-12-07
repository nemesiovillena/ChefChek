import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCarta, getPreviewSite } from "@/lib/chefchek-public-api";
import { SiteCarta } from "@/templates";

/** Vista previa de la carta: siempre al momento y fuera de buscadores. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

type Props = {
  params: Promise<{ host: string; locale: string }>;
  searchParams: Promise<{ preview?: string }>;
};

export default async function SiteCartaPreviewPage({ params, searchParams }: Props) {
  const { host, locale } = await params;
  const { preview = "" } = await searchParams;
  const domain = decodeURIComponent(host);
  const site = await getPreviewSite(domain, preview);
  if (!site || !site.locales.includes(locale) || !site.sections.carta) notFound();
  const carta = await getCarta(domain, preview);
  const linkQuery = `?preview=${encodeURIComponent(preview)}`;
  return <SiteCarta site={site} locale={locale} linkQuery={linkQuery} isPreview carta={carta} />;
}
