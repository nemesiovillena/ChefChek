'use client';

import { useState } from 'react';
import { Languages, Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useTranslateWebMenu, type MenuTranslations } from '@/hooks/use-web-menus';
import { useWebSite } from '@/hooks/use-web-site';
import { errorMessage, hintCls, inputCls, labelCls, secondaryBtnCls } from '../../carta/components/web-carta-styles';
import { WebRichTextEditor } from './web-rich-text-editor';

/** Campos de texto del menú que se traducen, en el orden de la ficha. */
const TEXT_FIELDS = [
  { key: 'name', label: 'Nombre', max: 160 },
  { key: 'label', label: 'Etiqueta de precio', max: 120 },
  { key: 'availabilityTag', label: 'Aviso destacado', max: 120 },
  { key: 'schedule', label: 'Horario', max: 300 },
  { key: 'info', label: 'Información', max: 800 },
] as const;

/**
 * Textos del menú en los otros idiomas de la web. «Traducir» los propone con
 * la IA del restaurante; se pueden retocar y se guardan con la ficha.
 */
export function WebMenuTranslationsEditor({
  value,
  onChange,
  source,
}: {
  value: MenuTranslations;
  onChange: (v: MenuTranslations) => void;
  source: Record<string, string>;
}) {
  const notify = useNotification();
  const site = useWebSite();
  const translate = useTranslateWebMenu();
  // Cambia al recibir una traducción: vuelve a montar los editores de descripción.
  const [version, setVersion] = useState(0);
  const locales = (site.data?.locales ?? []).filter((l) => l !== site.data?.defaultLocale);
  const nameOf = (code: string) => site.data?.options.locales.find((l) => l.code === code)?.name ?? code;

  if (site.isLoading) return null;
  if (locales.length === 0) {
    return <p className={hintCls}>La web solo está en español. Activa otros idiomas en Web → Configuración.</p>;
  }

  const set = (locale: string, field: string, text: string) =>
    onChange({ ...value, [locale]: { ...value[locale], [field]: text } });

  async function handleTranslate() {
    try {
      const fields = Object.fromEntries(Object.entries(source).map(([k, v]) => [k, v.trim() || null]));
      onChange({ ...value, ...(await translate.mutateAsync(fields)) });
      setVersion((v) => v + 1);
      notify({ type: 'success', title: 'Traducción propuesta', message: 'Revísala y pulsa Guardar.' });
    } catch (err) {
      notify({ type: 'error', title: 'No se ha podido traducir', message: errorMessage(err) });
    }
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        className={secondaryBtnCls}
        onClick={() => void handleTranslate()}
        disabled={translate.isPending || !source.name?.trim()}
      >
        {translate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4" strokeWidth={1.5} />}
        Traducir {locales.length > 1 ? 'a todos los idiomas' : `al ${nameOf(locales[0]).toLowerCase()}`}
      </button>
      {locales.map((locale) => (
        <fieldset key={locale} className="space-y-3 rounded-lg border border-[var(--outline-variant)] p-3">
          <legend className="px-1 text-sm font-medium">{nameOf(locale)}</legend>
          {TEXT_FIELDS.filter((f) => f.key === 'name' || source[f.key]?.trim()).map((f) => (
            <label key={f.key} className="block">
              <span className={labelCls}>{f.label}</span>
              <input
                value={value[locale]?.[f.key] ?? ''}
                onChange={(e) => set(locale, f.key, e.target.value)}
                placeholder={source[f.key]}
                maxLength={f.max}
                lang={locale}
                className={inputCls}
              />
            </label>
          ))}
          {source.descriptionHtml?.trim() && (
            <div>
              <span className={labelCls}>Descripción</span>
              <WebRichTextEditor
                key={`${locale}-${version}`}
                initialHtml={value[locale]?.descriptionHtml ?? ''}
                onChange={(html) => set(locale, 'descriptionHtml', html)}
                label={`Descripción en ${nameOf(locale)}`}
                lang={locale}
              />
            </div>
          )}
        </fieldset>
      ))}
      <p className={hintCls}>Lo que dejes vacío se ve en español.</p>
    </div>
  );
}
