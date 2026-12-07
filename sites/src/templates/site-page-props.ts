import type { PublicSite } from "@/lib/chefchek-public-api";

/** Lo que recibe cualquier plantilla para pintar una página. */
export interface SitePageProps {
  site: PublicSite;
  locale: string;
  /** Sufijo que hay que añadir a los enlaces internos (vista previa). */
  linkQuery: string;
  isPreview: boolean;
}
