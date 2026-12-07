import type { PublicMenuDetail } from "@/lib/chefchek-public-api";
import { messagesFor } from "@/messages";
import { formatDay, formatMenuPrice, localized, weekDayName } from "../menu-text";
import type { SitePageProps } from "../site-page-props";
import { EleganteShell } from "./elegante-shell";

/** Plantilla «elegante», página de un menú. */
export function EleganteMenuDetail(props: SitePageProps & { menu: PublicMenuDetail }) {
  const { locale, linkQuery, menu } = props;
  const t = messagesFor(locale).menus;
  const text = (field: string, original: string | null) => localized(menu.translations, locale, field, original);
  const label = text("label", menu.label);
  const tag = text("availabilityTag", menu.availabilityTag);
  const info = text("info", menu.info);
  const schedule = text("schedule", menu.schedule);
  // HTML saneado en ChefChek (solo formato de texto, sin atributos).
  const html = text("descriptionHtml", menu.descriptionHtml);
  const dates = [
    menu.startDate && `${t.from} ${formatDay(menu.startDate, locale)}`,
    menu.endDate && `${t.until} ${formatDay(menu.endDate, locale)}`,
  ].filter(Boolean);
  const days = menu.weekDays.map((d) => weekDayName(d, locale)).join(", ");

  return (
    <EleganteShell {...props} path={`/menus/${menu.slug}`} current="menus">
      <main className="carta menu-detail">
        <p className="menu-back">
          <a href={`/${locale}/menus${linkQuery}`}>← {t.back}</a>
        </p>
        {tag && <p className="menu-tag">{tag}</p>}
        <h1>{text("name", menu.name)}</h1>
        {menu.price !== null && (
          <p className="menu-detail-price">
            {formatMenuPrice(menu.price, locale)}
            {label && <span className="price-label"> · {label}</span>}
          </p>
        )}
        {menu.photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- fotos del CDN del restaurante
          <img className="menu-detail-photo" src={menu.photoUrl} alt="" />
        )}
        {(dates.length > 0 || days || schedule) && (
          <dl className="menu-facts">
            {dates.length > 0 && (
              <div>
                <dt className="sr-only">{t.from}</dt>
                <dd>{dates.join(" · ")}</dd>
              </div>
            )}
            {days && (
              <div>
                <dt>{t.days}</dt>
                <dd>{days}</dd>
              </div>
            )}
            {schedule && (
              <div>
                <dt>{t.schedule}</dt>
                <dd>{schedule}</dd>
              </div>
            )}
          </dl>
        )}
        {html && <div className="menu-content" dangerouslySetInnerHTML={{ __html: html }} />}
        {info && <p className="menu-info">{info}</p>}
        {menu.pdfUrl && (
          <p>
            <a className="menu-pdf" href={menu.pdfUrl} target="_blank" rel="noreferrer">
              {t.viewPdf}
            </a>
          </p>
        )}
      </main>
    </EleganteShell>
  );
}
