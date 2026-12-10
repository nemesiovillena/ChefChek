'use client';

import { Badge } from '@/components/ui/badge';
import type { AlbaranStatus } from '@/lib/api-albaran';

interface AlbaranStatusBadgeProps {
  status: AlbaranStatus;
}

const statusConfig: Record<AlbaranStatus, { label: string; variant: 'default' | 'secondary' | 'outline'; className: string }> = {
  PENDIENTE: { label: 'Pendiente', variant: 'secondary', className: 'bg-warning/10 text-warning hover:bg-warning/10' },
  REVISADO: { label: 'Pedido recibido', variant: 'secondary', className: 'bg-surface-variant text-on-surface-variant hover:bg-surface-variant' },
  CONFIRMADO: { label: 'Confirmado', variant: 'secondary', className: 'bg-success/10 text-success hover:bg-success/10' },
  ARCHIVADO: { label: 'Archivado', variant: 'outline', className: 'bg-surface-subtle text-text-soft hover:bg-surface-hover' },
};

export function AlbaranStatusBadge({ status }: AlbaranStatusBadgeProps) {
  const config = statusConfig[status];
  return (
    <Badge variant={config.variant} className={config.className}>
      {config.label}
    </Badge>
  );
}
