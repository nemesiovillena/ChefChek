'use client';

import { Badge } from '@/components/ui/badge';
import type { MatchStatus } from '@/lib/api-albaran';

interface LineMatchBadgeProps {
  matchStatus: MatchStatus;
  confidence?: number | null;
}

const matchConfig: Record<MatchStatus, { label: string; className: string }> = {
  NUEVO: { label: 'Nuevo', className: 'bg-error/10 text-error hover:bg-error/10' },
  MATCH_ALTO: { label: 'Seguro', className: 'bg-success/10 text-success hover:bg-success/10' },
  MATCH_DUDOSO: { label: 'Dudoso', className: 'bg-warning/10 text-warning hover:bg-warning/10' },
};

export function LineMatchBadge({ matchStatus, confidence }: LineMatchBadgeProps) {
  const config = matchConfig[matchStatus];
  const percentage = confidence ? `${Math.round(confidence * 100)} %` : null;
  // Palabra corta (Seguro/Dudoso/Nuevo) en vez del porcentaje: se entiende sin
  // saber qué mide y cabe igual en iPad. El porcentaje queda en el tooltip.
  const text = config.label;

  return (
    <Badge variant="secondary" className={config.className} title={percentage ? `Coincidencia con el artículo: ${config.label.toLowerCase()} (${percentage})` : config.label}>
      {text}
    </Badge>
  );
}
