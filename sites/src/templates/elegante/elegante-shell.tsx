import type { ReactNode } from "react";
import { LANGUAGE_NAMES, messagesFor } from "@/messages";
import type { SitePageProps } from "../site-page-props";

/**
 * Marco común de la plantilla «elegante»: aviso de vista previa, cabecera
 * con las secciones activas y pie con los idiomas. `path` es la ruta de la
 * página sin idioma ("" = inicio, "/carta"…), para cambiar de idioma sin
 * salir de ella.
 */
export function EleganteShell({
  site,
  locale,
  linkQuery,
  isPreview,
  path,
  current,
  children,
}: SitePageProps & { path: string; current?: string; children: ReactNode }) {
  const t = messagesFor(locale);
  const sections = Object.entries(t.sections).filter(([key]) => site.sections[key]);
  const year = new Date().getFullYear();

  return (
    <div className="tpl-elegante">
      {isPreview && <p className="preview-banner">{t.preview}</p>}
      <header className="site-header">
        <a className="brand" href={`/${locale}${linkQuery}`}>
          {site.restaurantName}
        </a>
        {sections.length > 0 && (
          <nav aria-label={site.restaurantName}>
            <ul>
              {sections.map(([key, label]) => (
                <li key={key}>
                  <a href={`/${locale}/${key}${linkQuery}`} aria-current={key === current ? "page" : undefined}>
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>

      {children}

      <footer className="site-footer">
        {site.locales.length > 1 && (
          <nav aria-label={t.languages}>
            <ul>
              {site.locales.map((code) => (
                <li key={code}>
                  <a
                    href={`/${code}${path}${linkQuery}`}
                    hrefLang={code}
                    lang={code}
                    aria-current={code === locale ? "page" : undefined}
                  >
                    {LANGUAGE_NAMES[code] ?? code}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <p>
          © {year} {site.restaurantName}. {t.rights}.
        </p>
      </footer>
    </div>
  );
}
