import type { PublicMenuCard } from "@/lib/chefchek-public-api";
import { messagesFor } from "@/messages";
import { formatDay, formatMenuPrice, localized } from "../menu-text";

/** Tarjeta de un menú en el listado; sin hooks, sirve en servidor y cliente. */
export function EleganteMenuCard({
  menu,
  locale,
  linkQuery,
}: {
  menu: PublicMenuCard;
  locale: string;
  linkQuery: string;
}) {
  const t = messagesFor(locale).menus;
  const name = localized(menu.translations, locale, "name", menu.name);
  const label = localized(menu.translations, locale, "label", menu.label);
  const tag = localized(menu.translations, locale, "availabilityTag", menu.availabilityTag);
  const dates = [
    menu.startDate && `${t.from} ${formatDay(menu.startDate, locale)}`,
    menu.endDate && `${t.until} ${formatDay(menu.endDate, locale)}`,
  ].filter(Boolean);
  return (
    <li className="menu-card">
      <a href={`/${locale}/menus/${menu.slug}${linkQuery}`}>
        {menu.photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- fotos del CDN del restaurante
          <img className="menu-card-photo" src={menu.photoUrl} alt="" loading="lazy" />
        )}
        <span className="menu-card-body">
          {tag && <span className="menu-tag">{tag}</span>}
          <span className="menu-card-name">{name}</span>
          {menu.price !== null && (
            <span className="menu-card-price">
              {formatMenuPrice(menu.price, locale)}
              {label && <span className="price-label"> · {label}</span>}
            </span>
          )}
          {dates.length > 0 && <span className="menu-card-dates">{dates.join(" · ")}</span>}
          <span className="menu-card-more">{t.viewMenu}</span>
        </span>
      </a>
    </li>
  );
}
