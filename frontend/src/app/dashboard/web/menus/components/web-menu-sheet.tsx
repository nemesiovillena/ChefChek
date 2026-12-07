'use client';

import { useState, type FormEvent } from 'react';
import { FileText, ImagePlus, Link2Off, Loader2, Save, Trash2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { useConfirm } from '@/contexts/confirm.context';
import { formatWebPrice } from '@/hooks/use-web-carta';
import {
  useDeleteWebMenu,
  useSaveWebMenu,
  useUploadWebMenuFile,
  WEEK_DAY_NAMES,
  WEEK_DAYS,
  type WebMenu,
  type WebMenuGroup,
} from '@/hooks/use-web-menus';
import { WebPosProductPicker } from '../../carta/components/web-pos-product-picker';
import {
  errorMessage,
  hintCls,
  inputCls,
  labelCls,
  primaryBtnCls,
  secondaryBtnCls,
  warnCls,
} from '../../carta/components/web-carta-styles';
import { WebMenuTranslationsEditor } from './web-menu-translations-editor';
import { WebRichTextEditor } from './web-rich-text-editor';

type PosLink = { id: string; code: string; name: string; amount: number | null } | null;

const toNumber = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

/**
 * Ficha de un menú de la web. `menu` null = menú nuevo. Se monta con `key`
 * por menú, así el formulario arranca siempre de sus datos guardados.
 */
export function WebMenuSheet({
  menu,
  groups,
  defaultGroupId,
  onClose,
}: {
  menu: WebMenu | null;
  groups: WebMenuGroup[];
  defaultGroupId: string | null;
  onClose: () => void;
}) {
  const notify = useNotification();
  const confirm = useConfirm();
  const save = useSaveWebMenu();
  const remove = useDeleteWebMenu();
  const upload = useUploadWebMenuFile();

  const [name, setName] = useState(menu?.name ?? '');
  const [slug, setSlug] = useState(menu?.slug ?? '');
  const [groupId, setGroupId] = useState(menu?.groupId ?? defaultGroupId ?? '');
  const [visible, setVisible] = useState(menu?.visible ?? false);
  const [photoUrl, setPhotoUrl] = useState(menu?.photoUrl ?? null);
  const [pos, setPos] = useState<PosLink>(
    menu?.posProduct ? { ...menu.posProduct, amount: menu.price.posAmount } : null,
  );
  const [manualPrice, setManualPrice] = useState(menu?.manualPrice == null ? '' : String(menu.manualPrice).replace('.', ','));
  const [label, setLabel] = useState(menu?.label ?? '');
  const [availabilityTag, setAvailabilityTag] = useState(menu?.availabilityTag ?? '');
  const [startDate, setStartDate] = useState(menu?.startDate ?? '');
  const [endDate, setEndDate] = useState(menu?.endDate ?? '');
  const [weekDays, setWeekDays] = useState<number[]>(menu?.weekDays ?? []);
  const [schedule, setSchedule] = useState(menu?.schedule ?? '');
  const [info, setInfo] = useState(menu?.info ?? '');
  const [descriptionHtml, setDescriptionHtml] = useState(menu?.descriptionHtml ?? '');
  const [pdfUrl, setPdfUrl] = useState(menu?.pdfUrl ?? null);
  const [translations, setTranslations] = useState(menu?.translations ?? {});

  const manual = toNumber(manualPrice);
  const differs = manual !== null && pos?.amount != null && Math.abs(manual - pos.amount) >= 0.005;
  const toggleDay = (d: number) => setWeekDays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d].sort()));

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (manual !== null && Number.isNaN(manual)) {
      notify({ type: 'error', title: 'Precio no válido', message: `Revisa «${manualPrice}».` });
      return;
    }
    try {
      await save.mutateAsync({
        id: menu?.id,
        data: {
          name: name.trim(),
          ...(slug.trim() && slug !== menu?.slug ? { slug: slug.trim() } : {}),
          groupId: groupId || null,
          visible,
          photoUrl,
          posProductId: pos?.id ?? null,
          manualPrice: manual,
          label: label.trim() || null,
          availabilityTag: availabilityTag.trim() || null,
          startDate: startDate || null,
          endDate: endDate || null,
          weekDays,
          schedule: schedule.trim() || null,
          info: info.trim() || null,
          descriptionHtml: descriptionHtml || null,
          pdfUrl,
          translations,
        },
      });
      notify({ type: 'success', title: menu ? 'Menú guardado' : 'Menú creado', message: visible ? 'Ya está en la web.' : 'Está oculto en la web.' });
      onClose();
    } catch (err) {
      notify({ type: 'error', title: 'No se ha guardado', message: errorMessage(err) });
    }
  }

  async function handleDelete() {
    if (!menu) return;
    const ok = await confirm({
      title: `¿Borrar el menú «${menu.name}»?`,
      description: 'Desaparece de la web y de este listado. En el TPV no cambia nada.',
      confirmText: 'Borrar menú',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(menu.id);
      onClose();
    } catch (err) {
      notify({ type: 'error', title: 'No se ha borrado', message: errorMessage(err) });
    }
  }

  async function handleUpload(file: File | undefined, set: (url: string) => void) {
    if (!file) return;
    try {
      set((await upload.mutateAsync(file)).url);
    } catch (err) {
      notify({ type: 'error', title: 'No se ha subido', message: errorMessage(err) });
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto data-[side=right]:sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{menu ? menu.name : 'Menú nuevo'}</SheetTitle>
        </SheetHeader>
        <form onSubmit={handleSubmit} className="space-y-6 px-4 pb-6">
          <section className="space-y-4" aria-labelledby="menu-general">
            <h3 id="menu-general" className="font-medium">General</h3>
            <label className="block">
              <span className={labelCls}>Nombre</span>
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>Dirección en la web</span>
              <div className="flex items-center gap-1">
                <span className={hintCls}>/menus/</span>
                <input
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                  placeholder="se crea con el nombre"
                  maxLength={80}
                  className={inputCls}
                />
              </div>
            </label>
            <label className="block">
              <span className={labelCls}>Grupo</span>
              <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className={inputCls}>
                <option value="">Sin grupo (sale en el listado de menús)</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                    {g.hasPassword ? ' (con contraseña)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-4">
              <div className="h-20 w-28 shrink-0 overflow-hidden rounded-lg bg-[var(--surface-container-high)]">
                {photoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- foto del CDN o de /uploads en desarrollo
                  <img src={photoUrl} alt="" className="h-full w-full object-cover" />
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <label className={`${secondaryBtnCls} cursor-pointer`}>
                  <ImagePlus className="h-4 w-4" strokeWidth={1.5} />
                  {photoUrl ? 'Cambiar foto' : 'Subir foto'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void handleUpload(e.target.files?.[0], setPhotoUrl)} />
                </label>
                {photoUrl && (
                  <button type="button" className={secondaryBtnCls} onClick={() => setPhotoUrl(null)}>
                    Quitar foto
                  </button>
                )}
              </div>
            </div>
            <div className="flex min-h-[48px] items-center justify-between gap-4">
              <span>Visible en la web</span>
              <Switch checked={visible} onCheckedChange={setVisible} aria-label="Visible en la web" />
            </div>
          </section>

          <section className="space-y-3" aria-labelledby="menu-price">
            <div>
              <h3 id="menu-price" className="font-medium">Precio por persona</h3>
              <p className={hintCls}>Enlázalo a su menú del TPV y el precio se actualiza solo.</p>
            </div>
            {pos ? (
              <div className="flex items-center justify-between gap-3 rounded-lg bg-[var(--surface-container-high)] px-3 py-2">
                <span className="min-w-0 text-sm">
                  <span className="block truncate font-medium">TPV {pos.code} · {pos.name}</span>
                  <span className={hintCls}>Precio de mesas: {formatWebPrice(pos.amount)}</span>
                </span>
                <button type="button" onClick={() => setPos(null)} className={`${secondaryBtnCls} shrink-0`} aria-label="Desenlazar del TPV">
                  <Link2Off className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            ) : (
              <WebPosProductPicker
                type="M"
                placeholder="Buscar el menú en el TPV"
                onPick={(p) => setPos({ id: p.id, code: p.code, name: p.name, amount: p.price })}
              />
            )}
            <label className="block">
              <span className={labelCls}>Precio escrito en ChefChek {pos ? '(manda sobre el del TPV)' : ''}</span>
              <input
                value={manualPrice}
                onChange={(e) => setManualPrice(e.target.value)}
                inputMode="decimal"
                placeholder={pos ? 'Vacío: el del TPV' : '0,00'}
                className={`${inputCls} max-w-[180px]`}
              />
            </label>
            {differs && (
              <p className={`flex flex-wrap items-center gap-2 text-sm ${warnCls}`}>
                No coincide con el TPV ({formatWebPrice(pos!.amount)}).
                <button type="button" onClick={() => setManualPrice('')} className="underline">
                  Usar el del TPV
                </button>
              </p>
            )}
            <label className="block">
              <span className={labelCls}>Etiqueta de precio (opcional)</span>
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Por persona, bebida aparte" maxLength={80} className={inputCls} />
            </label>
          </section>

          <section className="space-y-3" aria-labelledby="menu-availability">
            <h3 id="menu-availability" className="font-medium">Disponibilidad</h3>
            <label className="block">
              <span className={labelCls}>Aviso destacado (opcional)</span>
              <input value={availabilityTag} onChange={(e) => setAvailabilityTag(e.target.value)} placeholder="Solo mediodías" maxLength={80} className={inputCls} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={labelCls}>Desde (opcional)</span>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
              </label>
              <label className="block">
                <span className={labelCls}>Hasta (opcional)</span>
                <input type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
              </label>
            </div>
            {endDate && <p className={hintCls}>Deja de salir en la web al día siguiente de la fecha «Hasta».</p>}
            <fieldset>
              <legend className={labelCls}>Días de servicio (opcional)</legend>
              <div className="flex flex-wrap gap-2">
                {WEEK_DAYS.map((d, i) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={weekDays.includes(i + 1)}
                    aria-label={WEEK_DAY_NAMES[i]}
                    title={WEEK_DAY_NAMES[i]}
                    onClick={() => toggleDay(i + 1)}
                    className={`h-11 w-11 rounded-full border text-sm font-medium ${
                      weekDays.includes(i + 1)
                        ? 'border-[var(--primary)] bg-[var(--secondary-container)] text-[var(--on-secondary-container)]'
                        : 'border-[var(--outline-variant)]'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="block">
              <span className={labelCls}>Horario (opcional)</span>
              <input value={schedule} onChange={(e) => setSchedule(e.target.value)} placeholder="13:30 a 16:00" maxLength={200} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>Información (opcional)</span>
              <textarea value={info} onChange={(e) => setInfo(e.target.value)} placeholder="Mínimo 2 personas. Mesa completa." maxLength={500} rows={2} className={`${inputCls} py-2`} />
            </label>
          </section>

          <section className="space-y-3" aria-labelledby="menu-description">
            <h3 id="menu-description" className="font-medium">Contenido del menú</h3>
            <WebRichTextEditor initialHtml={descriptionHtml} onChange={setDescriptionHtml} label="Contenido del menú" />
            <div className="flex flex-wrap items-center gap-2">
              {pdfUrl ? (
                <>
                  <a href={pdfUrl} target="_blank" rel="noreferrer" className={secondaryBtnCls}>
                    <FileText className="h-4 w-4" strokeWidth={1.5} />
                    Ver PDF
                  </a>
                  <button type="button" className={secondaryBtnCls} onClick={() => setPdfUrl(null)}>
                    Quitar PDF
                  </button>
                </>
              ) : (
                <label className={`${secondaryBtnCls} cursor-pointer`}>
                  {upload.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" strokeWidth={1.5} />}
                  Subir PDF (opcional)
                  <input type="file" accept="application/pdf" className="sr-only" onChange={(e) => void handleUpload(e.target.files?.[0], setPdfUrl)} />
                </label>
              )}
            </div>
          </section>

          <section className="space-y-3" aria-labelledby="menu-languages">
            <h3 id="menu-languages" className="font-medium">Idiomas</h3>
            <WebMenuTranslationsEditor
              value={translations}
              onChange={setTranslations}
              source={{ name, label, availabilityTag, schedule, info, descriptionHtml }}
            />
          </section>

          <div className="flex flex-wrap gap-3">
            <button type="submit" className={primaryBtnCls} disabled={save.isPending || !name.trim()}>
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" strokeWidth={1.5} />}
              Guardar
            </button>
            {menu && (
              <button type="button" className={secondaryBtnCls} onClick={() => void handleDelete()} disabled={remove.isPending}>
                <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                Borrar menú
              </button>
            )}
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
