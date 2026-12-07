import type { PublicMenus } from "@/lib/chefchek-public-api";
import { messagesFor } from "@/messages";
import { localized } from "../menu-text";
import type { SitePageProps } from "../site-page-props";
import { EleganteMenuCard } from "./elegante-menu-card";
import { EleganteMenuGroupUnlock } from "./elegante-menu-group-unlock";
import { EleganteShell } from "./elegante-shell";

/** Plantilla «elegante», menús: los sueltos y, después, cada grupo. */
export function EleganteMenus(props: SitePageProps & { menus: PublicMenus; preview?: string }) {
  const { locale, linkQuery, menus } = props;
  const t = messagesFor(locale);
  const empty = menus.menus.length === 0 && menus.groups.length === 0;
  return (
    <EleganteShell {...props} path="/menus" current="menus">
      <main className="carta">
        <h1>{t.sections.menus}</h1>
        {empty && <p className="carta-empty">{t.menus.empty}</p>}
        {menus.menus.length > 0 && (
          <ul className="menu-cards">
            {menus.menus.map((m) => (
              <EleganteMenuCard key={m.slug} menu={m} locale={locale} linkQuery={linkQuery} />
            ))}
          </ul>
        )}
        {menus.groups.map((g) => {
          const description = localized(g.translations, locale, "description", g.description);
          return (
            <section key={g.id} className="carta-category">
              <h2>{localized(g.translations, locale, "name", g.name)}</h2>
              {description && <p className="dish-description">{description}</p>}
              {g.locked ? (
                <EleganteMenuGroupUnlock groupId={g.id} locale={locale} linkQuery={linkQuery} preview={props.preview} />
              ) : (
                <ul className="menu-cards">
                  {g.menus.map((m) => (
                    <EleganteMenuCard key={m.slug} menu={m} locale={locale} linkQuery={linkQuery} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </main>
    </EleganteShell>
  );
}
