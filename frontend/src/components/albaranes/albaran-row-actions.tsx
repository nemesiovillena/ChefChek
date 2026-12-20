'use client';

import Link from 'next/link';
import { MoreHorizontal, FileText, Trash2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import { deleteAlbaran, type Albaran } from '@/lib/api-albaran';
import { supplierAlbaranNumber } from '@/lib/albaran-display-number';

/**
 * Menú «⋯» de un albarán en el listado (tabla y tarjetas). Va fuera del enlace
 * que abre el albarán para que borrar nunca lo abra por error, y mide 44 px
 * para el dedo. Un albarán confirmado o archivado ya movió stock: no se puede
 * borrar, y el menú lo dice en vez de esconder la opción.
 */
export function AlbaranRowActions({ albaran, onDeleted }: { albaran: Albaran; onDeleted?: (id: string) => void }) {
  const addNotification = useNotification();
  const confirm = useConfirm();
  const canDelete = albaran.status === 'PENDIENTE' || albaran.status === 'REVISADO';
  const number = supplierAlbaranNumber(albaran.albaranNumber) || albaran.internalNumber || '';

  const handleDelete = async () => {
    const ok = await confirm({
      title: 'Eliminar albarán',
      description: number
        ? `El albarán ${number} irá a la Papelera, desde donde se puede recuperar.`
        : 'Este albarán irá a la Papelera, desde donde se puede recuperar.',
      confirmText: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await deleteAlbaran(albaran.id);
      onDeleted?.(albaran.id);
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo eliminar',
        message: err instanceof Error ? err.message : 'Inténtalo de nuevo en unos segundos.',
      });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={number ? `Acciones del albarán ${number}` : 'Acciones del albarán'}
        className="relative z-10 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface data-[popup-open]:bg-surface-container-high"
      >
        <MoreHorizontal className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-56">
        <DropdownMenuItem
          className="min-h-11 px-3"
          render={<Link href={`/dashboard/albaranes/${albaran.id}`} />}
        >
          <FileText strokeWidth={1.5} aria-hidden="true" />
          Abrir
        </DropdownMenuItem>
        {canDelete ? (
          <DropdownMenuItem variant="destructive" className="min-h-11 px-3" onClick={handleDelete}>
            <Trash2 strokeWidth={1.5} aria-hidden="true" />
            Eliminar…
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem disabled className="min-h-11 items-start px-3 py-2">
            <Trash2 strokeWidth={1.5} aria-hidden="true" className="mt-0.5" />
            <span className="max-w-52 whitespace-normal">
              No se puede eliminar: ya está confirmado y movió el stock
            </span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
