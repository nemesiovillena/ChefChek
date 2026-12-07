"use client";

import { useState } from "react";
import type { PublicCategory, PublicDish, Translations } from "@/lib/chefchek-public-api";
import { messagesFor } from "@/messages";

const ALLERGEN_FILES = [
  "gluten-derivados", "crustaceos", "huevos", "pescados", "cacahuetes", "soja", "lacteos",
  "apio", "mostaza", "granos-sesamo", "dioxido-azufre-sulfitos", "altramuces", "moluscos", "cascaras-frutos-secos",
];
const allergenSrc = (id: number) => `/allergens/${ALLERGEN_FILES[id - 1]}-300x300.webp`;

/** Nombre y descripción en el idioma de la página; si no están traducidos, en español. */
function tr(item: { name: string; description?: string | null; translations: Translations }, locale: string) {
  const t = item.translations?.[locale];
  return { name: t?.name || item.name, description: t?.description || item.description || null };
}

/** Un plato pasa el filtro si sus alérgenos están revisados y no lleva ninguno de los excluidos. */
function passes(dish: PublicDish, excluded: number[]) {
  return excluded.length === 0 || (dish.allergens !== null && !dish.allergens.some((a) => excluded.includes(a)));
}

function filterCategory(c: PublicCategory, excluded: number[]): PublicCategory | null {
  const dishes = c.dishes.filter((d) => passes(d, excluded));
  const subcategories = c.subcategories.map((s) => filterCategory(s, excluded)).filter((s) => s !== null);
  return dishes.length || subcategories.length ? { ...c, dishes, subcategories } : null;
}

/** Carta con filtro «sin estos alérgenos». Se pinta en el servidor completa; el filtro actúa en el navegador. */
export function EleganteCartaList({ carta, locale }: { carta: PublicCategory[]; locale: string }) {
  const t = messagesFor(locale);
  const [excluded, setExcluded] = useState<number[]>([]);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" });
  const shown = carta.map((c) => filterCategory(c, excluded)).filter((c) => c !== null);
  const toggle = (id: number) =>
    setExcluded((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  const price = (p: PublicDish["prices"][number]) =>
    p.amount === null ? t.carta.askPrice : `${money.format(p.amount)}${p.byWeight ? t.carta.perKg : ""}`;

  const dish = (d: PublicDish, i: number) => {
    const { name, description } = tr(d, locale);
    return (
      <li key={i} className="dish">
        {d.photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- fotos del CDN de cada restaurante
          <img className="dish-photo" src={d.photoUrl} alt="" loading="lazy" width={96} height={96} />
        )}
        <div className="dish-body">
          <div className="dish-head">
            <h3>{name}</h3>
            {d.prices.length > 0 && (
              <p className="dish-prices">
                {d.prices.map((p, j) => (
                  <span key={j}>
                    {p.label && (
                      <span className="price-label">{d.translations?.[locale]?.labels?.[p.label] || p.label} </span>
                    )}
                    {price(p)}
                  </span>
                ))}
              </p>
            )}
          </div>
          {description && <p className="dish-description">{description}</p>}
          {d.allergens && (
            <p className="dish-allergens">
              <span className="sr-only">{t.carta.allergens}: </span>
              {d.allergens.length === 0
                ? t.carta.noAllergens
                : d.allergens.map((a) => (
                    // eslint-disable-next-line @next/next/no-img-element -- pictograma estático
                    <img key={a} src={allergenSrc(a)} alt={t.allergenNames[a - 1]} title={t.allergenNames[a - 1]} width={24} height={24} />
                  ))}
            </p>
          )}
        </div>
      </li>
    );
  };

  const category = (c: PublicCategory, level: 2 | 3, i: number) => {
    const Heading = level === 2 ? "h2" : "h3";
    return (
      <section key={i} className={level === 2 ? "carta-category" : "carta-subcategory"}>
        <Heading>{tr(c, locale).name}</Heading>
        {c.dishes.length > 0 && <ul className="dishes">{c.dishes.map(dish)}</ul>}
        {c.subcategories.map((s, j) => category(s, 3, j))}
      </section>
    );
  };

  return (
    <>
      <details className="allergen-filter" open={excluded.length > 0 || undefined}>
        <summary>
          {t.carta.filterTitle}
          {excluded.length > 0 && ` (${excluded.length})`}
        </summary>
        <p>{t.carta.filterHint}</p>
        <div className="allergen-options">
          {t.allergenNames.map((label, i) => (
            <label key={i}>
              <input type="checkbox" checked={excluded.includes(i + 1)} onChange={() => toggle(i + 1)} />
              {/* eslint-disable-next-line @next/next/no-img-element -- pictograma estático */}
              <img src={allergenSrc(i + 1)} alt="" width={28} height={28} />
              {label}
            </label>
          ))}
        </div>
        {excluded.length > 0 && (
          <>
            <p className="allergen-note">{t.carta.unknownHidden}</p>
            <button type="button" onClick={() => setExcluded([])}>
              {t.carta.clear}
            </button>
          </>
        )}
      </details>
      {shown.length === 0 ? <p className="carta-empty">{t.carta.noMatches}</p> : shown.map((c, i) => category(c, 2, i))}
    </>
  );
}
