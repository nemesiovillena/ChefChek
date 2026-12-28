'use client';

import { useState } from 'react';
import SectionTabs from '@/components/shared/section-tabs';
import { useAgreedPricesToReview } from '@/hooks/use-agreed-price-review';
import { AgreedPriceReview } from './agreed-price-review';
import { PriceDeviationPanel } from './price-deviation-panel';

type View = 'repasar' | 'avisos';

/** Precios pactados: los que hay que decidir y los avisos de subida ya registrados. */
export function AgreedPricesTab({ canManage }: { canManage: boolean }) {
  const [view, setView] = useState<View>('repasar');
  const { data } = useAgreedPricesToReview();

  return (
    <>
      <SectionTabs<View>
        label="Precios pactados"
        tabs={[
          { id: 'repasar', label: 'Por repasar', count: data?.length },
          { id: 'avisos', label: 'Avisos de subida' },
        ]}
        active={view}
        onChange={setView}
      />
      {view === 'repasar' ? <AgreedPriceReview canManage={canManage} /> : <PriceDeviationPanel canManage={canManage} />}
    </>
  );
}
