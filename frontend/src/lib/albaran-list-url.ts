import type { AlbaranSortField } from '@/lib/api-albaran';

/**
 * Estado del listado de albaranes guardado en su dirección
 * (/dashboard/albaranes?pagina=2&q=jet…). Así, al abrir un albarán y volver,
 * el listado reaparece en la misma página y con los mismos filtros, y el
 * botón «atrás» del navegador también lo respeta.
 */

export type AlbaranStatusView = 'todos' | 'pendientes' | 'confirmados';

export interface AlbaranListView {
  page: number;
  search: string;
  status: AlbaranStatusView;
  dateFrom: string;
  dateTo: string;
  archived: boolean;
  sort: { by: AlbaranSortField; dir: 'asc' | 'desc' } | null;
}

export const ALBARANES_LIST_PATH = '/dashboard/albaranes';

const SORT_FIELDS: readonly AlbaranSortField[] = ['albaranNumber', 'supplier', 'date', 'status', 'lines', 'total'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Lee el listado de la dirección; lo que no se entienda se ignora. */
export function parseAlbaranListView(params: { get(name: string): string | null }): AlbaranListView {
  const page = Number.parseInt(params.get('pagina') ?? '', 10);
  const status = params.get('estado');
  const date = (name: string) => {
    const value = params.get(name) ?? '';
    return ISO_DATE.test(value) ? value : '';
  };
  const [by, dir] = (params.get('orden') ?? '').split('-');
  return {
    page: Number.isFinite(page) && page > 1 ? page : 1,
    search: params.get('q') ?? '',
    status: status === 'pendientes' || status === 'confirmados' ? status : 'todos',
    dateFrom: date('desde'),
    dateTo: date('hasta'),
    archived: params.get('vista') === 'archivados',
    sort:
      SORT_FIELDS.includes(by as AlbaranSortField) && (dir === 'asc' || dir === 'desc')
        ? { by: by as AlbaranSortField, dir }
        : null,
  };
}

/** Dirección del listado con ese estado; sin nada que guardar, la dirección limpia. */
export function albaranListHref(view: AlbaranListView): string {
  const params = new URLSearchParams();
  if (view.archived) params.set('vista', 'archivados');
  if (view.status !== 'todos') params.set('estado', view.status);
  if (view.search) params.set('q', view.search);
  if (view.dateFrom) params.set('desde', view.dateFrom);
  if (view.dateTo) params.set('hasta', view.dateTo);
  if (view.sort) params.set('orden', `${view.sort.by}-${view.sort.dir}`);
  if (view.page > 1) params.set('pagina', String(view.page));
  const query = params.toString();
  return query ? `${ALBARANES_LIST_PATH}?${query}` : ALBARANES_LIST_PATH;
}

/** Abre el albarán recordando a qué página del listado hay que volver. */
export function albaranDetailHref(id: string, listHref: string): string {
  const base = `${ALBARANES_LIST_PATH}/${id}/resumen`;
  return listHref === ALBARANES_LIST_PATH ? base : `${base}?returnTo=${encodeURIComponent(listHref)}`;
}

/**
 * ?returnTo= viene en la dirección: solo se acepta una ruta de la propia app,
 * nunca otra web («//otra.com» o «https://…»).
 */
export function safeReturnTo(raw: string | null): string | null {
  return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : null;
}
