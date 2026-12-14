"use client";

import Link from "next/link";
import { formatShortDate } from "@/lib/utils";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import { useCompraSupplierOptions } from "@/hooks/use-purchase-lists";
import {
  ACTIVE_ORDER_STATUSES,
  HISTORY_ORDER_STATUSES,
  ORDER_STATUS_META,
  usePurchaseOrders,
  type PurchaseOrderStatus,
} from "@/hooks/use-purchase-orders";

type OrdersView = "active" | "history";

const VIEW_TABS: { value: OrdersView; label: string }[] = [
  { value: "active", label: "En curso" },
  { value: "history", label: "Histórico" },
];

const euro = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
});

export function PedidosTab() {
  const router = useRouter();
  const [view, setView] = useState<OrdersView>("active");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<PurchaseOrderStatus | "">("");
  const [supplierId, setSupplierId] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data: suppliers } = useCompraSupplierOptions();
  const { data, isLoading, error } = usePurchaseOrders({
    page,
    limit: 25,
    view,
    status,
    supplierId,
    search: search.trim() || undefined,
    ...(view === "history" ? { dateFrom, dateTo } : {}),
  });

  const orders = data?.data ?? [];
  const totalPages = data?.totalPages ?? 1;
  const statusOptions =
    view === "history" ? HISTORY_ORDER_STATUSES : ACTIVE_ORDER_STATUSES;

  const resetPage = () => setPage(1);

  const handleViewChange = (next: OrdersView) => {
    setView(next);
    setStatus("");
    resetPage();
  };

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      setSearch(value);
      resetPage();
    }, 300);
  };

  return (
    <div className="space-y-4">
      <div role="tablist" className="flex gap-2">
        {VIEW_TABS.map((tab) => (
          <button
            key={tab.value}
            role="tab"
            aria-selected={view === tab.value}
            onClick={() => handleViewChange(tab.value)}
            className={`rounded-xl px-4 py-2 text-sm font-medium transition ${
              view === tab.value
                ? "bg-[var(--primary)] text-primary-foreground"
                : "bg-[var(--surface-container-low)] text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-auto">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--on-surface-variant)]" />
          <input
            aria-label="Buscar pedido por número"
            value={searchTerm}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Buscar por número (PED-...)"
            className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] py-2 pl-9 pr-3 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)]"
          />
        </div>
        <select
          aria-label="Filtrar por estado"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as PurchaseOrderStatus | "");
            resetPage();
          }}
          className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] sm:w-auto"
        >
          <option value="">
            {view === "history" ? "Todo el histórico" : "Todos en curso"}
          </option>
          {statusOptions.map((value) => (
            <option key={value} value={value}>
              {ORDER_STATUS_META[value].label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por proveedor"
          value={supplierId}
          onChange={(e) => {
            setSupplierId(e.target.value);
            resetPage();
          }}
          className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] sm:w-auto"
        >
          <option value="">Todos los proveedores</option>
          {(suppliers ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {view === "history" && (
          <>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                resetPage();
              }}
              aria-label="Desde"
              className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] sm:w-auto"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                resetPage();
              }}
              aria-label="Hasta"
              className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] sm:w-auto"
            />
          </>
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-[var(--on-surface-variant)]">
          <Loader2 className="h-5 w-5 animate-spin" /> Cargando pedidos...
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-[var(--error-container)] p-6 text-[var(--on-error-container)]">
          No se pudieron cargar los pedidos: {error.message}
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-10 text-center text-[var(--on-surface-variant)]">
          {view === "history"
            ? "No hay pedidos recibidos o cancelados con estos filtros."
            : "No hay pedidos en curso. Crea una lista de compra y genera tu primer pedido desde la pestaña Listas."}
        </div>
      ) : (
        <>
          {/* Móvil: una tarjeta por pedido en vez de la tabla de 7 columnas. */}
          <ul className="space-y-2 md:hidden" aria-label="Pedidos">
            {orders.map((order) => {
              const meta = ORDER_STATUS_META[order.status];
              return (
                <li key={order.id}>
                  <Link
                    href={`/dashboard/compras/pedidos/${order.id}`}
                    className="block rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--on-surface)]">
                        {order.orderNumber}
                      </span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-medium ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                    </span>
                    <span className="mt-1 flex items-center justify-between gap-2 text-sm text-[var(--on-surface-variant)]">
                      <span className="truncate">
                        {order.supplier?.name ?? "Sin proveedor"}
                      </span>
                      <span className="shrink-0 font-medium text-[var(--on-surface)]">
                        {euro.format(order.expectedTotal)}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-xs text-[var(--on-surface-variant)]">
                      {formatShortDate(order.createdAt)}
                      {(order._count?.incidents ?? 0) > 0 && (
                        <span className="text-warning">
                          {" "}
                          · {order._count?.incidents} incidencia
                          {order._count?.incidents === 1 ? "" : "s"} sin cerrar
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto rounded-2xl border border-[var(--outline-variant)] md:block">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="bg-[var(--surface-container)] text-left text-[var(--on-surface-variant)]">
                  <th className="px-4 py-3 font-medium">Número</th>
                  <th className="px-4 py-3 font-medium">Proveedor</th>
                  <th className="px-4 py-3 font-medium">Local</th>
                  <th className="px-4 py-3 font-medium">Estado</th>
                  <th className="px-4 py-3 text-right font-medium">Líneas</th>
                  <th className="px-4 py-3 text-right font-medium">
                    Total est.
                  </th>
                  <th className="px-4 py-3 font-medium">Fecha</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const meta = ORDER_STATUS_META[order.status];
                  return (
                    <tr
                      key={order.id}
                      onClick={() =>
                        router.push(`/dashboard/compras/pedidos/${order.id}`)
                      }
                      className="cursor-pointer border-t border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] transition hover:bg-[var(--surface-container-low)]"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-[var(--on-surface)]">
                        {/* La fila entera abre el pedido con el ratón; el enlace hace
                          lo mismo con teclado y lector de pantalla. */}
                        <Link
                          href={`/dashboard/compras/pedidos/${order.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                        >
                          {order.orderNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-[var(--on-surface)]">
                        {order.supplier?.name ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-[var(--on-surface-variant)]">
                        {order.location?.name ?? "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-medium ${meta.className}`}
                        >
                          {meta.label}
                        </span>
                        {(order._count?.incidents ?? 0) > 0 && (
                          <span
                            title="Incidencias del pedido sin cerrar"
                            className="ml-2 whitespace-nowrap rounded-full bg-warning px-2 py-0.5 text-xs font-semibold text-on-warning"
                          >
                            {order._count?.incidents} pendiente
                            {order._count?.incidents === 1 ? "" : "s"}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-[var(--on-surface-variant)]">
                        {order._count?.lines ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-[var(--on-surface)]">
                        {euro.format(order.expectedTotal)}
                      </td>
                      <td className="px-4 py-3 text-[var(--on-surface-variant)]">
                        {formatShortDate(order.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm text-[var(--on-surface-variant)]">
          <span>
            Página {page} de {totalPages} · {data?.total ?? 0} pedidos
          </span>
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            aria-label="Página anterior"
            className="rounded-lg border border-[var(--outline-variant)] p-2 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            aria-label="Página siguiente"
            className="rounded-lg border border-[var(--outline-variant)] p-2 disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
