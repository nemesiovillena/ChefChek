import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import type { SupplierPriceTrend } from '@/hooks/use-suppliers';
import { cn, formatPercent } from '@/lib/utils';

interface Props {
  /** Tendencia ya cargada (la lista la pide de una vez para todos). */
  trend: SupplierPriceTrend | undefined;
  isLoading?: boolean;
}

export function SupplierPriceTrendBadge({ trend, isLoading }: Props) {
  if (isLoading) return <span className="text-on-surface-variant text-xs">Cargando…</span>;
  if (!trend) return null;

  const { status, percentage } = trend;

  const configs = {
    increased: {
      bg: 'bg-error/10',
      text: 'text-error',
      icon: TrendingUp,
      label: 'Subió'
    },
    decreased: {
      bg: 'bg-secondary-container/40',
      text: 'text-secondary',
      icon: TrendingDown,
      label: 'Bajó'
    },
    stable: {
      bg: 'bg-surface-variant',
      text: 'text-on-surface-variant',
      icon: Minus,
      label: 'Sin cambios'
    }
  };

  const config = configs[status];
  const Icon = config.icon;

  return (
    <div className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs', config.bg, config.text)}>
      <Icon className="h-3 w-3" />
      <span>{config.label}</span>
      {status !== 'stable' && <span>({formatPercent(percentage)})</span>}
    </div>
  );
}