'use client';

import { Badge } from '@/components/ui/badge';
import type { MatchStatus } from '@/lib/api-albaran';

interface LineMatchBadgeProps {
  matchStatus: MatchStatus;
  confidence?: number | null;
}

const matchConfig: Record<MatchStatus, { label: string; className: string }> = {
  NUEVO: { label: 'Nuevo', className: 'bg-error/10 text-error hover:bg-error/10' },
  MATCH_ALTO: { label: 'Alto', className: 'bg-success/10 text-success hover:bg-success/10' },
  MATCH_DUDOSO: { label: 'Dudoso', className: 'bg-warning/10 text-warning hover:bg-warning/10' },
};

export function LineMatchBadge({ matchStatus, confidence }: LineMatchBadgeProps) {
  const config = matchConfig[matchStatus];
  const percentage = confidence ? `${Math.round(confidence * 100)}%` : null;
  // MATCH_ALTO: el porcentaje ya es autoexplicativo (verde=alto), se omite la
  // etiqueta para que la línea quepa en iPad sin scroll horizontal.
  const text = matchStatus === 'MATCH_ALTO' ? (percentage ?? config.label) : config.label;

  return (
    <Badge variant="secondary" className={config.className} title={percentage ? `${config.label} (${percentage})` : config.label}>
      {text}
    </Badge>
  );
}
