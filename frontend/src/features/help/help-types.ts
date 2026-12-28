export interface HelpSection {
  title: string;
  /** Texto con **negrita** para los nombres que se ven en pantalla. */
  items: string[];
  /** Los puntos son pasos que se siguen en orden. */
  steps?: boolean;
}

export interface HelpGuide {
  id: string;
  title: string;
  /** Para qué sirve el módulo, en una frase. */
  summary: string;
  /**
   * Rutas que explica (por prefijo). La primera es la que abre el módulo. La
   * guía se muestra solo si el menú de la persona incluye alguna.
   */
  paths: string[];
  sections: HelpSection[];
  /** Guía más detallada dentro de ChefChek; se enlaza si la persona puede abrirla. */
  more?: { label: string; href: string };
}
