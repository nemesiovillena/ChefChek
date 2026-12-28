'use client';

import { useMemo } from 'react';
import { useVisibleNav } from '@/features/modules/hooks/use-visible-nav';
import { SETTINGS_LINK } from '@/features/modules/lib/nav-config';
import { helpGroups } from './help-guides';

/** Guías de los módulos activos que esta persona puede abrir. */
export function useHelpGroups() {
  const { groups, showSettings } = useVisibleNav();
  return useMemo(
    () => helpGroups(showSettings ? [...groups, { title: 'Ajustes', items: [SETTINGS_LINK] }] : groups),
    [groups, showSettings],
  );
}
