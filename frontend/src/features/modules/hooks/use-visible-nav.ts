'use client';

import { useMemo } from 'react';
import { useAuth } from '@/contexts/auth.context';
import { NAV_GROUPS, SETTINGS_LINK, sectionKeyForItem } from '../lib/nav-config';
import { useModules } from './use-modules';
import { useSectionAccess } from './use-section-access';

/** Roles that see nav items flagged `managerOnly`. */
const NAV_MANAGER_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];

/**
 * Lo que esta persona puede abrir desde el menú: quita lo de módulos apagados y
 * lo que su rol o su puesto ocultan, y los grupos que quedan vacíos. El menú y
 * la Ayuda salen de aquí, así nunca enseñan cosas distintas.
 */
export function useVisibleNav() {
  const { user } = useAuth();
  const { isEnabled } = useModules();
  const { canEnter } = useSectionAccess();
  const role = user?.role ?? '';
  const isSharedAccount = user?.isSharedAccount === true;

  const groups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter(
          (item) =>
            isEnabled(item.moduleId) &&
            canEnter(sectionKeyForItem(item)) &&
            (!item.managerOnly || NAV_MANAGER_ROLES.includes(role) || (item.extraRoles?.includes(role) ?? false)) &&
            (!item.personalAccountOnly || !isSharedAccount) &&
            !item.hiddenForRoles?.includes(role) &&
            (!item.onlyRoles || item.onlyRoles.includes(role)),
        ),
      })).filter((group) => group.items.length > 0),
    [isEnabled, canEnter, role, isSharedAccount],
  );

  return { groups, showSettings: !SETTINGS_LINK.hiddenForRoles?.includes(role) };
}
