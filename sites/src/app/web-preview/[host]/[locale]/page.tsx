import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPreviewSite } from "@/lib/chefchek-public-api";
import { SiteHome } from "@/templates";

/** Vista previa de una web en borrador: siempre al momento y fuera de buscadores. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

type Props = {
  params: Promise<{ host: string; locale: string }>;
  searchParams: Promise<{ preview?: string }>;
};

export default async function SitePreviewPage({ params, searchParams }: Props) {
  const { host, locale } = await params;
  const { preview = "" } = await searchParams;
  const site = await getPreviewSite(decodeURIComponent(host), preview);
  if (!site || !site.locales.includes(locale)) notFound();
  const linkQuery = `?preview=${encodeURIComponent(preview)}`;
  return <SiteHome site={site} locale={locale} linkQuery={linkQuery} isPreview />;
}
