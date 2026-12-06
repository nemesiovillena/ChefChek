'use client';

import { GestionPageShell } from '@/features/gestion/components/gestion-page-shell';
import { GestionVoidsView } from '@/features/gestion/components/gestion-voids-view';

export default function GestionVoidsPage() {
  return (
    <GestionPageShell>
      <GestionVoidsView />
    </GestionPageShell>
  );
}
