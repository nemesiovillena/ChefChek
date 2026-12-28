'use client';

import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useNotification } from '@/components/notification-system';
import { resolveErrorMessage } from '@/hooks/use-api';
import { useStoragePlaces, type StorageCategory } from '@/hooks/use-storage-places';
import type { WarehouseResponse } from '@/hooks/use-warehouse';
import { plural } from '@/lib/utils';
import ProductCombobox, { type ComboboxProduct } from '@/app/dashboard/recipes/components/product-combobox';

const UNDECIDED = 'none';

/** Categorías con su ruta («Pescado › Azul») y, si heredan, de qué almacén. */
function withPath(categories: StorageCategory[]) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return categories
    .map((category) => {
      const names = [category.name];
      let inheritedId: string | null = null;
      const seen = new Set([category.id]);
      let parent = category.parentId ? byId.get(category.parentId) : undefined;
      while (parent && !seen.has(parent.id)) {
        seen.add(parent.id);
        names.unshift(parent.name);
        inheritedId ??= parent.warehouseId;
        parent = parent.parentId ? byId.get(parent.parentId) : undefined;
      }
      return { ...category, path: names.join(' › '), inheritedId };
    })
    .sort((a, b) => a.path.localeCompare(b.path, 'es'));
}

interface WarehousePickerProps {
  label: string;
  value: string | null;
  warehouses: WarehouseResponse[];
  /** Texto de la opción vacía; sin él, hay que elegir un almacén. */
  emptyLabel?: string;
  disabled?: boolean;
  onChange: (warehouseId: string | null) => void;
}

function WarehousePicker({ label, value, warehouses, emptyLabel, disabled, onChange }: WarehousePickerProps) {
  const nameOf = (id: string) => warehouses.find((w) => w.id === id)?.name ?? emptyLabel ?? 'Elige almacén';
  return (
    <Select
      value={value ?? UNDECIDED}
      onValueChange={(next) => next && next !== (value ?? UNDECIDED) && onChange(next === UNDECIDED ? null : next)}
      disabled={disabled}
    >
      <SelectTrigger className="h-11! w-full text-base sm:h-9! sm:w-64 sm:text-sm" aria-label={label}>
        <SelectValue>{(id: string) => nameOf(id)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {emptyLabel && <SelectItem value={UNDECIDED}>{emptyLabel}</SelectItem>}
        {warehouses.map((w) => (
          <SelectItem key={w.id} value={w.id} className="max-sm:min-h-11">
            {w.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Dónde se guarda cada cosa: se elige por categoría y se apuntan aparte los
 * artículos que van a otro sitio. Los albaranes proponen ese almacén en cada
 * línea y las ventas descuentan de él.
 */
export default function StoragePlacesTab({ warehouses }: { warehouses: WarehouseResponse[] }) {
  const { categories, products, undecided, isLoading, error, refetch, save } = useStoragePlaces();
  const addNotification = useNotification();
  const [newProduct, setNewProduct] = useState<ComboboxProduct | null>(null);
  const active = warehouses.filter((w) => w.isActive);
  const savingId = save.isPending ? save.variables?.id : null;

  const store = async (kind: 'categorias' | 'articulos', id: string, warehouseId: string | null) => {
    try {
      await save.mutateAsync({ kind, id, warehouseId });
      return true;
    } catch (err) {
      addNotification({ type: 'error', title: 'No se pudo guardar', message: resolveErrorMessage(err, '') });
      return false;
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
        Cargando categorías
      </div>
    );
  }
  if (error) {
    return (
      <Card className="items-start gap-3 p-6">
        <p className="text-sm text-error">No se pudo cargar dónde se guarda cada cosa.</p>
        <Button variant="outline" onClick={() => refetch()}>
          Reintentar
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-semibold text-text-strong">Dónde se guarda cada cosa</h2>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          Los albaranes proponen ese almacén en cada línea y las ventas de Cuiner descuentan de él. Cambiarlo no mueve
          lo que ya hay guardado.
        </p>
      </div>

      {undecided.length > 0 && (
        <section aria-labelledby="storage-undecided">
          <h3 id="storage-undecided" className="font-semibold text-text-strong">
            Artículos sin sitio
          </h3>
          <p className="mt-1 text-sm text-text-muted">
            Los quitaste de su almacén al contar. Mientras no elijas, se cuentan en el almacén predeterminado.
          </p>
          <ul className="mt-3 divide-y divide-line-soft border-y border-line-soft">
            {undecided.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{p.name}</p>
                  {p.categoryName && <p className="text-xs text-text-muted">{p.categoryName}</p>}
                </div>
                <WarehousePicker
                  label={`Se guarda en, ${p.name}`}
                  value={null}
                  warehouses={active}
                  disabled={savingId === p.id}
                  onChange={(warehouseId) => store('articulos', p.id, warehouseId)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="storage-products">
        <h3 id="storage-products" className="font-semibold text-text-strong">
          Artículos que van a otro sitio
        </h3>
        <p className="mt-1 text-sm text-text-muted">No siguen a su categoría.</p>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="w-full sm:max-w-sm">
            <Label className="mb-1.5">Artículo</Label>
            <div className="flex">
              <ProductCombobox
                value={newProduct?.id ?? ''}
                label={newProduct?.name}
                onSelect={setNewProduct}
                placeholder="Buscar artículo"
              />
            </div>
          </div>
          <div>
            <Label className="mb-1.5">Se guarda en</Label>
            <WarehousePicker
              label={newProduct ? `Se guarda en, ${newProduct.name}` : 'Se guarda en'}
              value={null}
              warehouses={active}
              disabled={!newProduct || save.isPending}
              onChange={async (warehouseId) => {
                if (newProduct && (await store('articulos', newProduct.id, warehouseId))) setNewProduct(null);
              }}
            />
          </div>
        </div>
        {products.length > 0 && (
          <ul className="mt-4 divide-y divide-line-soft border-y border-line-soft">
            {products.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{p.name}</p>
                  {p.categoryName && <p className="text-xs text-text-muted">{p.categoryName}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <WarehousePicker
                    label={`Se guarda en, ${p.name}`}
                    value={p.warehouseId}
                    warehouses={active}
                    disabled={savingId === p.id}
                    onChange={(warehouseId) => store('articulos', p.id, warehouseId)}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="max-sm:h-11 max-sm:w-11"
                    disabled={savingId === p.id}
                    onClick={() => store('articulos', p.id, null)}
                    aria-label={`Guardar ${p.name} donde su categoría`}
                    title="Guardar donde su categoría"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="storage-categories">
        <h3 id="storage-categories" className="font-semibold text-text-strong">
          Por categoría
        </h3>
        {categories.length === 0 ? (
          <p className="mt-2 text-sm text-text-muted">Aún no hay categorías de artículos. Créalas en Artículos.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line-soft border-y border-line-soft">
            {withPath(categories).map((c) => {
              const inherited = active.find((w) => w.id === c.inheritedId)?.name;
              return (
                <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{c.path}</p>
                    <p className="text-xs text-text-muted">{plural(c.productCount, 'artículo', 'artículos')}</p>
                  </div>
                  <WarehousePicker
                    label={`Se guarda en, ${c.path}`}
                    value={c.warehouseId}
                    warehouses={active}
                    emptyLabel={inherited ? `${inherited} (como la de arriba)` : 'Sin decidir'}
                    disabled={savingId === c.id}
                    onChange={(warehouseId) => store('categorias', c.id, warehouseId)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
