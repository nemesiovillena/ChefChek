import type { ComponentType } from "react";
import type { PublicCategory, PublicMenuDetail, PublicMenus } from "@/lib/chefchek-public-api";
import { EleganteCarta } from "./elegante/elegante-carta";
import { EleganteHome } from "./elegante/elegante-home";
import { EleganteMenuDetail } from "./elegante/elegante-menu-detail";
import { EleganteMenus } from "./elegante/elegante-menus";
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

type MenusProps = SitePageProps & { menus: PublicMenus; preview?: string };
const MENUS_BY_TEMPLATE: Record<string, ComponentType<MenusProps>> = {
  elegante: EleganteMenus,
};

export function SiteMenus(props: MenusProps) {
  const Menus = MENUS_BY_TEMPLATE[props.site.templateKey] ?? EleganteMenus;
  return <Menus {...props} />;
}

type MenuProps = SitePageProps & { menu: PublicMenuDetail };
const MENU_BY_TEMPLATE: Record<string, ComponentType<MenuProps>> = {
  elegante: EleganteMenuDetail,
};

export function SiteMenu(props: MenuProps) {
  const Menu = MENU_BY_TEMPLATE[props.site.templateKey] ?? EleganteMenuDetail;
  return <Menu {...props} />;
}
