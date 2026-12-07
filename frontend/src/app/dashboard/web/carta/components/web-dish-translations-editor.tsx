'use client';

import { Languages, Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useTranslateWebText, type WebTranslations } from '@/hooks/use-web-carta';
import { useWebSite } from '@/hooks/use-web-site';
import { errorMessage, hintCls, inputCls, labelCls, secondaryBtnCls } from './web-carta-styles';

/**
 * Textos del plato en los otros idiomas de la web. «Traducir» los propone con
 * la IA del restaurante a partir de lo escrito en español; se pueden retocar
 * a mano y se guardan con el resto de la ficha.
 */
export function WebDishTranslationsEditor({
  value,
  onChange,
  source,
}: {
  value: WebTranslations;
  onChange: (v: WebTranslations) => void;
  source: { name: string; description: string; labels: string[] };
}) {
  const notify = useNotification();
  const site = useWebSite();
  const translate = useTranslateWebText();
  const locales = (site.data?.locales ?? []).filter((l) => l !== site.data?.defaultLocale);
  const nameOf = (code: string) => site.data?.options.locales.find((l) => l.code === code)?.name ?? code;

  if (site.isLoading) return null;
  if (locales.length === 0) {
    return <p className={hintCls}>La web solo está en español. Activa otros idiomas en Web → Configuración.</p>;
  }

  const set = (locale: string, patch: { name?: string; description?: string; labels?: Record<string, string> }) =>
    onChange({ ...value, [locale]: { ...value[locale], ...patch } });

  async function handleTranslate() {
    try {
      const result = await translate.mutateAsync({
        name: source.name.trim(),
        description: source.description.trim() || null,
        labels: source.labels,
      });
      onChange({ ...value, ...result });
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
        disabled={translate.isPending || !source.name.trim()}
      >
        {translate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4" strokeWidth={1.5} />}
        Traducir {locales.length > 1 ? 'a todos los idiomas' : `al ${nameOf(locales[0]).toLowerCase()}`}
      </button>
      {locales.map((locale) => (
        <fieldset key={locale} className="space-y-3 rounded-lg border border-[var(--outline-variant)] p-3">
          <legend className="px-1 text-sm font-medium">{nameOf(locale)}</legend>
          <label className="block">
            <span className={labelCls}>Nombre</span>
            <input
              value={value[locale]?.name ?? ''}
              onChange={(e) => set(locale, { name: e.target.value })}
              placeholder={source.name}
              maxLength={160}
              lang={locale}
              className={inputCls}
            />
          </label>
          {source.description.trim() && (
            <label className="block">
              <span className={labelCls}>Descripción</span>
              <textarea
                value={value[locale]?.description ?? ''}
                onChange={(e) => set(locale, { description: e.target.value })}
                placeholder={source.description}
                maxLength={1200}
                rows={2}
                lang={locale}
                className={`${inputCls} py-2`}
              />
            </label>
          )}
          {source.labels.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {source.labels.map((label) => (
                <label key={label} className="min-w-[140px] flex-1">
                  <span className={labelCls}>«{label}»</span>
                  <input
                    value={value[locale]?.labels?.[label] ?? ''}
                    onChange={(e) => set(locale, { labels: { ...value[locale]?.labels, [label]: e.target.value } })}
                    placeholder={label}
                    maxLength={40}
                    lang={locale}
                    className={inputCls}
                  />
                </label>
              ))}
            </div>
          )}
        </fieldset>
      ))}
      <p className={hintCls}>Lo que dejes vacío se ve en español.</p>
    </div>
  );
}
