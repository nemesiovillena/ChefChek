'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ClipboardList, Loader2, Search } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWarehouseArticles, type WarehouseArticle } from '@/hooks/use-storage-places';
import type { WarehouseResponse } from '@/hooks/use-warehouse';
import { isCleanStock } from '@/lib/stock-state';
import { quantityText } from '@/lib/inventory-count-units';
import { cn, foldAccents, plural } from '@/lib/utils';

const NO_CATEGORY = 'Sin categoría';

function byCategory(articles: WarehouseArticle[]) {
  const groups = new Map<string, WarehouseArticle[]>();
  for (const article of articles) {
    const name = article.categoryName ?? NO_CATEGORY;
    groups.set(name, [...(groups.get(name) ?? []), article]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, 'es'));
}

function ArticleRow({ article, countHref }: { article: WarehouseArticle; countHref: string }) {
  const { quantity, cleanQuantity, unit } = article;
  const notes = [
    article.shelf !== null && `Balda ${article.shelf}`,
    article.storedIn && `Se guarda en ${article.storedIn}`,
    ...article.elsewhere.map(
      (s) => `${quantityText(s.quantity, unit)}${isCleanStock(s) ? ' en limpio' : ''} en ${s.warehouseName}`,
    ),
  ].filter(Boolean);
  return (
    <li>
      <Link
        href={`${countHref}&articulo=${article.id}`}
        className="flex min-h-11 items-start justify-between gap-4 py-3 hover:bg-surface-subtle"
      >
        <span className="min-w-0">
          <span className="block break-words text-sm font-medium">{article.name}</span>
          {notes.length > 0 && <span className="mt-0.5 block text-xs text-text-muted">{notes.join(' · ')}</span>}
        </span>
        <span className="shrink-0 text-right text-sm tabular-nums">
          {quantity === 0 && cleanQuantity === 0 ? (
            <span className="text-text-muted">Sin stock aquí</span>
          ) : (
            <>
              {quantity !== 0 && (
                <span className={`block ${quantity < 0 ? 'text-error' : ''}`}>{quantityText(quantity, unit)}</span>
              )}
              {cleanQuantity !== 0 && <span className="block">{quantityText(cleanQuantity, unit)} en limpio</span>}
            </>
          )}
        </span>
      </Link>
    </li>
  );
}

/** Artículos de un almacén, por categoría. Tocar uno abre su recuento en el inventario del almacén. */
export default function WarehouseArticles({ warehouse, onBack }: { warehouse: WarehouseResponse; onBack: () => void }) {
  const { data: articles = [], isLoading, error, refetch } = useWarehouseArticles(warehouse.id);
  const [search, setSearch] = useState('');
  const countHref = `/dashboard/warehouse?tab=inventarios&almacen=${warehouse.id}`;
  const query = foldAccents(search.trim());
  const visible = articles.filter((a) => foldAccents(`${a.name} ${a.categoryName ?? ''}`).includes(query));
  const withStock = articles.filter((a) => a.quantity !== 0 || a.cleanQuantity !== 0).length;

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-text-muted hover:text-text-default"
      >
        <ArrowLeft aria-hidden className="h-4 w-4" strokeWidth={1.5} /> Almacenes
      </button>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{warehouse.name}</h2>
          {articles.length > 0 && (
            <p className="mt-1 text-sm text-text-muted">
              {plural(articles.length, 'artículo', 'artículos')}, {withStock} con stock aquí
            </p>
          )}
        </div>
        {warehouse.isActive && (
          <Link href={countHref} className={cn(buttonVariants(), 'h-11 max-sm:w-full')}>
            <ClipboardList aria-hidden className="mr-2 h-4 w-4" strokeWidth={1.5} />
            Contar este almacén
          </Link>
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-text-muted">
          <Loader2 aria-hidden className="h-5 w-5 animate-spin" />
          Cargando artículos
        </div>
      ) : error ? (
        <div className="space-y-3">
          <p className="text-sm text-error">No se pudieron cargar los artículos de {warehouse.name}.</p>
          <Button variant="outline" className="max-sm:h-11" onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      ) : articles.length === 0 ? (
        <p className="max-w-xl text-sm text-text-muted">
          Aquí no se guarda ningún artículo ni hay stock. Elige qué categorías van a este almacén en{' '}
          <Link href="/dashboard/warehouse?tab=sitios" className="text-primary underline">
            Dónde se guarda
          </Link>
          .
        </p>
      ) : (
        <>
          <div className="relative max-w-md">
            <Search
              aria-hidden
              strokeWidth={1.5}
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={`Buscar en ${warehouse.name}`}
              placeholder="Buscar artículo o categoría"
              className="h-11 pl-9"
            />
          </div>
          {visible.length === 0 && (
            <p className="text-sm text-text-muted">Ningún artículo de este almacén coincide con «{search.trim()}».</p>
          )}
          {byCategory(visible).map(([category, rows]) => (
            <section key={category} aria-label={category}>
              <h3 className="flex items-baseline justify-between gap-4 text-sm font-semibold text-text-strong">
                {category}
                <span className="font-normal text-text-muted">{rows.length}</span>
              </h3>
              <ul className="mt-1 divide-y divide-line-soft border-y border-line-soft">
                {rows.map((article) => (
                  <ArticleRow key={article.id} article={article} countHref={countHref} />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
