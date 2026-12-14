'use client';

import Link from 'next/link';
import { AlbaranStatusBadge } from './albaran-status-badge';
import { deleteAlbaran, type Albaran } from '@/lib/api-albaran';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import { FileText, Building2, Calendar, Euro, Layers, Trash2 } from 'lucide-react';
import { supplierAlbaranNumber } from '@/lib/albaran-display-number';

interface AlbaranCardProps {
  albaran: Albaran;
  onDelete?: (id: string) => void;
}

export function AlbaranCard({ albaran, onDelete }: AlbaranCardProps) {
  // El backend rechaza borrar albaranes confirmados/archivados (stock ya asentado)
  const canDelete = albaran.status === 'PENDIENTE' || albaran.status === 'REVISADO';
  const addNotification = useNotification();
  const confirm = useConfirm();

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount);
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.preventDefault(); // Prevent navigation from Link
    e.stopPropagation();
    const number = albaran.albaranNumber || albaran.internalNumber || '';
    const ok = await confirm({
      title: 'Eliminar albarán',
      description: number
        ? `¿Estás seguro de eliminar el albarán ${number}? Esta acción no se puede deshacer.`
        : '¿Estás seguro de eliminar este albarán? Esta acción no se puede deshacer.',
      confirmText: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await deleteAlbaran(albaran.id);
      onDelete?.(albaran.id);
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo eliminar',
        message: err instanceof Error ? err.message : 'Error al eliminar albarán',
      });
    }
  };

  return (
    <Link href={`/dashboard/albaranes/${albaran.id}`} className="block min-w-0">
      <div className="bg-surface-raised rounded-xl border border-line-soft shadow-sm hover:shadow-md transition-shadow duration-200 p-5 cursor-pointer group relative">
        {/* min-w-0 + truncate: un número de albarán largo empujaba el estado y
            la papelera fuera de la tarjeta en móvil */}
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex min-w-0 items-center gap-2">
            <div className="w-10 h-10 shrink-0 rounded-lg bg-secondary-container/50 flex items-center justify-center">
              <FileText className="h-5 w-5 text-primary" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-semibold text-text-strong">
                {supplierAlbaranNumber(albaran.albaranNumber) || 'Sin número'}
              </h2>
              {albaran.internalNumber && (
                <p className="text-xs text-text-muted">Ref: {albaran.internalNumber}</p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <AlbaranStatusBadge status={albaran.status} />
            {canDelete ? (
              <button
                onClick={handleDelete}
                className="md:opacity-0 md:group-hover:opacity-100 transition-opacity p-1 rounded-md hover:bg-error/10 text-text-muted hover:text-error"
                title="Eliminar albarán"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : (
              // No borrable: el stock ya está asentado (CONFIRMADO/ARCHIVADO).
              // Se muestra deshabilitado con tooltip en vez de oculto, para que se entienda por qué.
              <button
                type="button"
                disabled
                title="No se puede eliminar: el stock ya está asentado (albarán confirmado o archivado)"
                className="p-1 rounded-md text-text-muted cursor-not-allowed"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2 text-sm text-text-soft">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-text-muted" />
            <span className={albaran.supplier ? undefined : 'text-warning'}>
              {albaran.supplier?.name || 'Falta el proveedor: ábrelo para elegirlo'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-text-muted" />
            <span>{formatDate(albaran.date)}</span>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-line-soft">
            <div className="flex items-center gap-2">
              <Euro className="h-4 w-4 text-text-muted" />
              <span className="font-semibold text-text-strong">{formatCurrency(albaran.total)}</span>
            </div>
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-text-muted" />
              <span>{albaran._count?.lines || 0} líneas</span>
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
}
