import { LANGUAGE_NAMES, messagesFor } from "@/messages";
import type { SitePageProps } from "../site-page-props";

/**
 * Plantilla «elegante», página de inicio mínima: nombre del restaurante,
 * menú con las secciones activas e idiomas. Los bloques de contenido llegan
 * en las fases siguientes.
 */
export function EleganteHome({ site, locale, linkQuery, isPreview }: SitePageProps) {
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
                  <a href={`/${locale}/${key}${linkQuery}`}>{label}</a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>

      <main className="hero">
        <h1>{site.restaurantName}</h1>
      </main>

      <footer className="site-footer">
        {site.locales.length > 1 && (
          <nav aria-label={t.languages}>
            <ul>
              {site.locales.map((code) => (
                <li key={code}>
                  <a
                    href={`/${code}${linkQuery}`}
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
