import type { ComponentType } from "react";
import type { PublicCategory } from "@/lib/chefchek-public-api";
import { EleganteCarta } from "./elegante/elegante-carta";
import { EleganteHome } from "./elegante/elegante-home";
import type { SitePageProps } from "./site-page-props";

/**
 * Plantillas disponibles. Añadir una plantilla = una carpeta con los mismos
 * componentes y una línea aquí; el backend solo guarda su clave.
 */
const HOME_BY_TEMPLATE: Record<string, ComponentType<SitePageProps>> = {
  elegante: EleganteHome,
};

export function SiteHome(props: SitePageProps) {
  const Home = HOME_BY_TEMPLATE[props.site.templateKey] ?? EleganteHome;
  return <Home {...props} />;
}

const CARTA_BY_TEMPLATE: Record<string, ComponentType<SitePageProps & { carta: PublicCategory[] }>> = {
  elegante: EleganteCarta,
};

export function SiteCarta(props: SitePageProps & { carta: PublicCategory[] }) {
  const Carta = CARTA_BY_TEMPLATE[props.site.templateKey] ?? EleganteCarta;
  return <Carta {...props} />;
}
