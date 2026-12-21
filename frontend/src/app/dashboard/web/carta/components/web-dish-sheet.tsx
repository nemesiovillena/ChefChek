'use client';

import { useState, type FormEvent } from 'react';
import { ImagePlus, Loader2, Save, Trash2 } from 'lucide-react';
import AllergenIcon from '@/components/shared/allergen-icon';
import AllergenPicker from '@/components/shared/allergen-picker';
import { useNotification } from '@/components/notification-system';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { useConfirm } from '@/contexts/confirm.context';
import { useRecipeOptions } from '@/hooks/use-recipes';
import {
  DESCRIPTION_TONES,
  useDeleteWebDish,
  useSaveWebDish,
  useSuggestWebDishDescription,
  useUploadWebPhoto,
  type DescriptionTone,
  type WebCategory,
  type WebDish,
} from '@/hooks/use-web-carta';
import { WebDishPricesEditor, type PriceDraft } from './web-dish-prices-editor';
import { WebDishTranslationsEditor } from './web-dish-translations-editor';
import { errorMessage, hintCls, inputCls, labelCls, primaryBtnCls, secondaryBtnCls } from './web-carta-styles';

/** Categorías como opciones «Vinos › Tintos», cada subcategoría tras su padre. */
export function categoryOptions(categories: WebCategory[]) {
  const roots = categories.filter((c) => !c.parentId);
  return roots.flatMap((r) => [
    { id: r.id, label: r.name },
    ...categories.filter((c) => c.parentId === r.id).map((c) => ({ id: c.id, label: `${r.name} › ${c.name}` })),
  ]);
}

function toDrafts(dish: WebDish | null): PriceDraft[] {
  return (dish?.prices ?? []).map((p) => ({
    key: p.id,
    label: p.label ?? '',
    manualPrice: p.manualPrice === null ? '' : String(p.manualPrice).replace('.', ','),
    pos: p.posProduct && {
      id: p.posProduct.id,
      code: p.posProduct.code,
      name: p.posProduct.name,
      amount: p.resolved.posAmount,
      byWeight: p.resolved.byWeight,
    },
  }));
}

/**
 * Ficha del plato de la web: datos generales, precios enlazados al TPV y
 * alérgenos. `dish` null = plato nuevo sin TPV. Se monta con `key` por plato,
 * así el formulario arranca siempre de sus datos guardados.
 */
export function WebDishSheet({
  dish,
  categories,
  defaultCategoryId,
  onClose,
}: {
  dish: WebDish | null;
  categories: WebCategory[];
  defaultCategoryId?: string;
  onClose: () => void;
}) {
  const notify = useNotification();
  const confirm = useConfirm();
  const save = useSaveWebDish();
  const remove = useDeleteWebDish();
  const upload = useUploadWebPhoto();
  const recipes = useRecipeOptions();
  const options = categoryOptions(categories);

  const [name, setName] = useState(dish?.name ?? '');
  const [description, setDescription] = useState(dish?.description ?? '');
  const [categoryId, setCategoryId] = useState(dish?.categoryId ?? defaultCategoryId ?? options[0]?.id ?? '');
  const [photoUrl, setPhotoUrl] = useState(dish?.photoUrl ?? null);
  const [visible, setVisible] = useState(dish?.visible ?? false);
  const [prices, setPrices] = useState<PriceDraft[]>(() => toDrafts(dish));
  const [recipeId, setRecipeId] = useState(dish?.recipeId ?? '');
  const [manualAllergens, setManualAllergens] = useState(dish?.manualAllergens ?? []);
  const [reviewed, setReviewed] = useState(dish?.allergensReviewed ?? false);
  const [translations, setTranslations] = useState(dish?.translations ?? {});
  const labels = [...new Set(prices.map((p) => p.label.trim()).filter(Boolean))];
  const [tone, setTone] = useState<DescriptionTone>('cercano');
  const suggest = useSuggestWebDishDescription();

  async function handleSuggest() {
    if (!dish) return;
    try {
      const r = await suggest.mutateAsync({ id: dish.id, tone });
      if (r.description) {
        setDescription(r.description);
      } else if (r.rejected) {
        notify({ type: 'error', title: 'Propuesta descartada', message: r.rejected });
      }
    } catch (err) {
      notify({ type: 'error', title: 'No se ha generado', message: errorMessage(err) });
    }
  }

  const fromTpv = !recipeId && dish?.allergens.source === 'tpv';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const badPrice = prices.find((p) => p.manualPrice.trim() !== '' && Number.isNaN(Number(p.manualPrice.replace(',', '.'))));
    if (badPrice) {
      notify({ type: 'error', title: 'Precio no válido', message: `Revisa «${badPrice.manualPrice}».` });
      return;
    }
    try {
      await save.mutateAsync({
        id: dish?.id,
        data: {
          name: name.trim(),
          description: description.trim() || null,
          categoryId,
          photoUrl,
          visible,
          recipeId: recipeId || null,
          manualAllergens,
          allergensReviewed: reviewed || manualAllergens.length > 0,
          translations,
          prices: prices.map((p) => ({
            label: p.label.trim() || null,
            posProductId: p.pos?.id ?? null,
            manualPrice: p.manualPrice.trim() === '' ? null : Number(p.manualPrice.replace(',', '.')),
          })),
        },
      });
      notify({ type: 'success', title: dish ? 'Plato guardado' : 'Plato creado', message: visible ? 'Ya está en la web.' : 'Está oculto en la web.' });
      onClose();
    } catch (err) {
      notify({ type: 'error', title: 'No se ha guardado', message: errorMessage(err) });
    }
  }

  async function handleDelete() {
    if (!dish) return;
    const ok = await confirm({
      title: `¿Quitar «${dish.name}» de la carta de la web?`,
      description: 'Desaparece de la web y de este listado. En el TPV no cambia nada.',
      confirmText: 'Quitar de la carta',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(dish.id);
      onClose();
    } catch (err) {
      notify({ type: 'error', title: 'No se ha quitado', message: errorMessage(err) });
    }
  }

  async function handlePhoto(file: File | undefined) {
    if (!file) return;
    try {
      setPhotoUrl((await upload.mutateAsync(file)).photoUrl);
    } catch (err) {
      notify({ type: 'error', title: 'No se ha subido la foto', message: errorMessage(err) });
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto data-[side=right]:sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{dish ? dish.name : 'Plato nuevo'}</SheetTitle>
        </SheetHeader>
        <form onSubmit={handleSubmit} className="space-y-6 px-4 pb-6">
          <section className="space-y-4" aria-labelledby="dish-general">
            <h3 id="dish-general" className="font-medium">
              General
            </h3>
            <label className="block">
              <span className={labelCls}>Nombre en la web</span>
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>Descripción (opcional)</span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={1000}
                rows={3}
                className={`${inputCls} py-2`}
              />
            </label>
            <div className="space-y-2">
              <div className="flex flex-wrap items-end gap-2">
                <label className="block">
                  <span className={labelCls}>Tono</span>
                  <select value={tone} onChange={(e) => setTone(e.target.value as DescriptionTone)} className={inputCls}>
                    {DESCRIPTION_TONES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className={secondaryBtnCls}
                  disabled={!dish || suggest.isPending}
                  onClick={handleSuggest}
                >
                  {suggest.isPending ? 'Generando…' : 'Generar con IA'}
                </button>
              </div>
              <p className={hintCls}>
                {dish
                  ? 'Redacta con los ingredientes de la ficha. Revísala antes de guardar.'
                  : 'Guarda el plato primero para generar la descripción con IA.'}
              </p>
            </div>
            <label className="block">
              <span className={labelCls}>Categoría</span>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required className={inputCls}>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-4">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-[var(--surface-container-high)]">
                {photoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- foto del CDN o de /uploads en desarrollo
                  <img src={photoUrl} alt="" className="h-full w-full object-cover" />
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <label className={`${secondaryBtnCls} cursor-pointer`}>
                  {upload.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" strokeWidth={1.5} />}
                  {photoUrl ? 'Cambiar foto' : 'Subir foto'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => void handlePhoto(e.target.files?.[0])}
                  />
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

          <section className="space-y-3" aria-labelledby="dish-prices">
            <div>
              <h3 id="dish-prices" className="font-medium">
                Precios
              </h3>
              <p className={hintCls}>Enlaza cada precio a su código del TPV y el precio se actualiza solo.</p>
            </div>
            <WebDishPricesEditor value={prices} onChange={setPrices} />
          </section>

          <section className="space-y-3" aria-labelledby="dish-allergens">
            <h3 id="dish-allergens" className="font-medium">
              Alérgenos
            </h3>
            <label className="block">
              <span className={labelCls}>Receta de ChefChek</span>
              <select value={recipeId} onChange={(e) => setRecipeId(e.target.value)} className={inputCls}>
                <option value="">Sin receta</option>
                {recipes.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            {recipeId ? (
              <p className={hintCls}>
                Los alérgenos salen de la receta
                {recipeId === dish?.recipeId ? ':' : ' (se ven al guardar).'}
              </p>
            ) : fromTpv ? (
              <p className={hintCls}>Salen de la receta enlazada al plato del TPV:</p>
            ) : null}
            {(recipeId && recipeId === dish?.recipeId) || fromTpv ? (
              <div className="flex flex-wrap gap-2">
                {dish!.allergens.ids.length === 0 ? (
                  <span className={hintCls}>Sin alérgenos.</span>
                ) : (
                  dish!.allergens.ids.map((id) => <AllergenIcon key={id} id={id} size={32} />)
                )}
              </div>
            ) : null}
            {!recipeId && !fromTpv && (
              <>
                <p className={hintCls}>Sin receta: márcalos a mano.</p>
                <AllergenPicker value={manualAllergens} onChange={setManualAllergens} />
                <div className="flex min-h-[48px] items-center justify-between gap-4">
                  <span>Revisado: {manualAllergens.length ? 'tiene estos alérgenos' : 'no tiene alérgenos'}</span>
                  <Switch
                    checked={reviewed || manualAllergens.length > 0}
                    disabled={manualAllergens.length > 0}
                    onCheckedChange={setReviewed}
                    aria-label="Alérgenos revisados"
                  />
                </div>
              </>
            )}
          </section>

          <section className="space-y-3" aria-labelledby="dish-languages">
            <h3 id="dish-languages" className="font-medium">
              Idiomas
            </h3>
            <WebDishTranslationsEditor
              value={translations}
              onChange={setTranslations}
              source={{ name, description, labels }}
            />
          </section>

          <div className="flex flex-wrap gap-3">
            <button type="submit" className={primaryBtnCls} disabled={save.isPending || !name.trim() || !categoryId}>
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" strokeWidth={1.5} />}
              Guardar
            </button>
            {dish && (
              <button type="button" className={secondaryBtnCls} onClick={handleDelete} disabled={remove.isPending}>
                <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                Quitar de la carta
              </button>
            )}
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
