'use client';

import { useState, type FormEvent } from 'react';
import { ExternalLink, Eye, Loader2, Save } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { Switch } from '@/components/ui/switch';
import { useUpdateWebSite, useWebSitePreview, type WebSiteSettings } from '@/hooks/use-web-site';

const cardCls = 'rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-4 space-y-4';
const titleCls = 'font-medium text-[var(--on-surface)]';
const hintCls = 'text-sm text-[var(--on-surface-variant)]';
// Inputs de 16 px como mínimo: iOS no hace zoom al escribir.
const inputCls =
  'min-h-[48px] w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 text-base';
const primaryBtnCls =
  'flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 font-medium text-primary-foreground disabled:opacity-40';
const secondaryBtnCls =
  'flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 font-medium disabled:opacity-40';

function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Inténtalo de nuevo.';
}

export function WebSiteSettingsForm({ site }: { site: WebSiteSettings }) {
  const notify = useNotification();
  const update = useUpdateWebSite();
  const preview = useWebSitePreview();
  const [customDomain, setCustomDomain] = useState(site.customDomain ?? '');
  const [templateKey, setTemplateKey] = useState(site.templateKey);
  const [published, setPublished] = useState(site.published);
  const [sections, setSections] = useState(site.sections);
  const [locales, setLocales] = useState(site.locales);
  const extraLocales = site.options.locales.filter((l) => l.code !== site.defaultLocale);
  const baseLocaleName = site.options.locales.find((l) => l.code === site.defaultLocale)?.name ?? site.defaultLocale;
  const liveUrl = site.customDomain ? `https://${site.customDomain}` : null;
  // La vista previa enseña lo guardado: con cambios pendientes confundiría.
  const dirty =
    (customDomain.trim() || null) !== (site.customDomain ?? null) ||
    templateKey !== site.templateKey ||
    published !== site.published ||
    Object.keys({ ...site.sections, ...sections }).some((k) => !!sections[k] !== !!site.sections[k]) ||
    [...locales].sort().join() !== [...site.locales].sort().join();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      await update.mutateAsync({ customDomain: customDomain.trim() || null, templateKey, published, sections, locales });
      notify({ type: 'success', title: 'Web guardada', message: published ? 'Los cambios ya están en la web.' : '' });
    } catch (err) {
      notify({ type: 'error', title: 'No se ha guardado', message: errorMessage(err) });
    }
  }

  async function handlePreview() {
    try {
      await preview.mutateAsync();
    } catch (err) {
      notify({ type: 'error', title: 'No hay vista previa', message: errorMessage(err) });
    }
  }

  function toggleLocale(code: string, on: boolean) {
    setLocales((current) => (on ? [...current, code] : current.filter((c) => c !== code)));
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <section className={cardCls} aria-labelledby="web-domain">
        <h3 id="web-domain" className={titleCls}>
          Dirección de la web
        </h3>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-[var(--on-surface-variant)]">Dominio</span>
          <input
            value={customDomain}
            onChange={(e) => setCustomDomain(e.target.value)}
            placeholder="carta.mirestaurante.com"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            className={inputCls}
          />
        </label>
        <p className={hintCls}>
          Sin https://. Para que funcione, el dominio tiene que apuntar al servidor de ChefChek (te lo configuramos al
          activarlo).
        </p>
      </section>

      <section className={cardCls} aria-labelledby="web-template">
        <h3 id="web-template" className={titleCls}>
          Plantilla
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {site.options.templates.map((t) => (
            <label
              key={t.key}
              className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                templateKey === t.key ? 'border-[var(--primary)]' : 'border-[var(--outline-variant)]'
              } ${t.available ? '' : 'cursor-not-allowed opacity-60'}`}
            >
              <input
                type="radio"
                name="template"
                value={t.key}
                checked={templateKey === t.key}
                disabled={!t.available}
                onChange={() => setTemplateKey(t.key)}
                className="mt-1 h-5 w-5 accent-[var(--primary)]"
              />
              <span>
                <span className="block font-medium">
                  {t.name}
                  {!t.available && <span className="ml-2 text-sm font-normal text-[var(--on-surface-variant)]">Próximamente</span>}
                </span>
                <span className={hintCls}>{t.description}</span>
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className={cardCls} aria-labelledby="web-sections">
        <div>
          <h3 id="web-sections" className={titleCls}>
            Secciones
          </h3>
          <p className={hintCls}>Las secciones apagadas desaparecen del menú de la web.</p>
        </div>
        <ul className="grid gap-x-6 sm:grid-cols-2">
          {site.options.sections.map((s) => (
            <li key={s.key} className="flex min-h-[48px] items-center justify-between gap-4">
              <span>{s.label}</span>
              <Switch
                checked={sections[s.key] ?? false}
                onCheckedChange={(on) => setSections((current) => ({ ...current, [s.key]: on }))}
                aria-label={`Mostrar ${s.label}`}
              />
            </li>
          ))}
        </ul>
      </section>

      <section className={cardCls} aria-labelledby="web-locales">
        <div>
          <h3 id="web-locales" className={titleCls}>
            Idiomas
          </h3>
          <p className={hintCls}>
            {baseLocaleName} siempre está activo. Los textos de los demás idiomas se traducen con el botón «Traducir» de
            cada ficha; lo que no esté traducido se ve en {baseLocaleName.toLowerCase()}.
          </p>
        </div>
        <ul className="grid gap-x-6 sm:grid-cols-2">
          {extraLocales.map((l) => (
            <li key={l.code} className="flex min-h-[48px] items-center justify-between gap-4">
              <span>{l.name}</span>
              <Switch
                checked={locales.includes(l.code)}
                onCheckedChange={(on) => toggleLocale(l.code, on)}
                aria-label={`Activar ${l.name}`}
              />
            </li>
          ))}
        </ul>
      </section>

      <section className={cardCls} aria-labelledby="web-publish">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="web-publish" className={titleCls}>
              Publicada
            </h3>
            <p className={hintCls}>
              Mientras esté en borrador nadie la ve, salvo con el enlace de vista previa.
            </p>
          </div>
          <Switch checked={published} onCheckedChange={setPublished} aria-label="Web publicada" />
        </div>
        {preview.data && (
          <p className="text-sm">
            <a href={preview.data.url} target="_blank" rel="noreferrer" className="break-all text-[var(--primary)] underline">
              Abrir la vista previa
            </a>{' '}
            <span className="text-[var(--on-surface-variant)]">
              (vale hasta {new Date(preview.data.expiresAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })})
            </span>
          </p>
        )}
      </section>

      <div className="flex flex-wrap gap-3">
        <button type="submit" className={primaryBtnCls} disabled={update.isPending}>
          {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Guardar
        </button>
        <button
          type="button"
          className={secondaryBtnCls}
          onClick={handlePreview}
          disabled={preview.isPending || !site.customDomain || dirty}
          title={!site.customDomain ? 'Guarda primero el dominio' : dirty ? 'Guarda primero los cambios' : undefined}
        >
          {preview.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
          Vista previa
        </button>
        {liveUrl && site.published && (
          <a href={liveUrl} target="_blank" rel="noreferrer" className={secondaryBtnCls}>
            <ExternalLink className="h-4 w-4" />
            Ver web
          </a>
        )}
      </div>
      {dirty && (
        <p role="status" className="text-sm font-medium text-[var(--warning,#b45309)] dark:text-[#ffb870]">
          Tienes cambios sin guardar. Pulsa Guardar para que lleguen a la web y a la vista previa.
        </p>
      )}
    </form>
  );
}
