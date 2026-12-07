import type { ComponentType } from "react";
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
