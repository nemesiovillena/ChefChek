'use client';

import { useAuth } from '@/contexts/auth.context';
import Image from 'next/image';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { LoaderCircle, LogOut, Menu, Moon, Sun, User } from 'lucide-react';
import { useWebSocketNotifications } from '@/hooks/use-websocket';
import { useModules } from '@/features/modules/hooks/use-modules';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';
import { AssistantFloatingWidget } from '@/components/assistant/assistant-floating-widget';
import { TeamIncidentsBadge } from '@/components/team-incidents-badge';
import { sectionHrefFor, usageAudience } from '@/features/modules/lib/mobile-nav';
import { roleLabel } from '@/lib/role-labels';
import { HeaderNavMenus } from './header-nav-menus';
import { HeaderNotifications } from './header-notifications';
import { MainMenuPanel } from './main-menu-panel';
import { MobileBottomNav } from './mobile-bottom-nav';
import {
  SETTINGS_LINK,
  NAV_GROUPS,
  moduleForPath,
  sectionForPath,
  isPathHiddenForRole,
  sectionKeyForItem,
} from '@/features/modules/lib/nav-config';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

/** Roles that see nav items flagged `managerOnly`. */
const NAV_MANAGER_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];

/** Entrada del menú que lleva el número de incidencias del personal. */
const INCIDENTS_HREF = '/dashboard/check-in';

function getInitials(name?: string): string {
  if (!name) return '';
  const parts = name.trim().split(/\s+/);
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('');
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { modules, refetch, isEnabled } = useModules();
  const { map: sectionAccess, refetch: refetchSections, canSee, canEnter } = useSectionAccess();
  const showAssistant = isEnabled('asistente-ia') && canSee('asistente-ia');
  const [isDark, setIsDark] = useState(() => {
    if (typeof window === 'undefined') return true;
    const savedTheme = localStorage.getItem('theme');
    return savedTheme ? savedTheme === 'dark' : true;
  });
  const { unreadCount, markAsRead, markAllAsRead, notifications } = useWebSocketNotifications();
  /** Menú completo: «Más» de la barra inferior y «Menú» de la cabecera hasta xl. */
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  // Al cerrarlo, el foco vuelve al botón que lo abrió.
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const menuOpenerRef = useRef<HTMLElement | null>(null);
  const toggleMenu = () => {
    if (!showMobileMenu) menuOpenerRef.current = document.activeElement as HTMLElement | null;
    setShowMobileMenu(!showMobileMenu);
  };
  const closeMenu = () => {
    setShowMobileMenu(false);
    menuOpenerRef.current?.focus();
  };


  // Load module activation states + per-role section access for the current
  // tenant once authenticated. `refetchSections` ensures a fresh map after a
  // logout/login as a different user (the store is module-level).
  useEffect(() => {
    if (isAuthenticated) {
      refetch();
      refetchSections();
    }
  }, [isAuthenticated, refetch, refetchSections]);

  // Block direct URL access to disabled modules OR sections hidden for the
  // user's role: redirect to /dashboard.
  useEffect(() => {
    if (!modules || !sectionAccess) return; // wait until states are loaded
    const mod = moduleForPath(pathname);
    if (mod && !isEnabled(mod)) {
      router.replace('/dashboard');
      return;
    }
    const section = sectionForPath(pathname);
    if (section && !canEnter(section)) {
      router.replace('/dashboard');
      return;
    }
    if (isPathHiddenForRole(pathname, user?.role)) {
      router.replace('/dashboard');
    }
  }, [pathname, modules, sectionAccess, isEnabled, canEnter, router, user?.role]);

  // React to a 403 from a disabled module or a hidden section (dispatched by
  // api-client): just refresh the module/section state. Redirecting is left to
  // the effect above, which re-runs when that state changes and only leaves the
  // route when the CURRENT page's section/module is the one that's hidden.
  //
  // Not redirecting here is deliberate: pages for an allowed section often embed
  // calls to other sections (e.g. the Albaranes page loads the Artículos /
  // Proveedores pickers). A 403 from one of those embedded calls must not kick
  // the user off a page they are allowed to see.
  useEffect(() => {
    const onBlocked = () => {
      refetch();
      refetchSections();
    };
    window.addEventListener('chefchek:module-disabled', onBlocked);
    window.addEventListener('chefchek:section-hidden', onBlocked);
    return () => {
      window.removeEventListener('chefchek:module-disabled', onBlocked);
      window.removeEventListener('chefchek:section-hidden', onBlocked);
    };
  }, [refetch, refetchSections]);

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  const toggleTheme = () => {
    const nextTheme = !isDark;
    setIsDark(nextTheme);
    localStorage.setItem('theme', nextTheme ? 'dark' : 'light');
  };

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, isLoading, router]);

  // Filter nav groups: hide items whose module is disabled for the tenant OR
  // whose section is hidden for the user's role; drop groups left empty.
  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter(
          (item) =>
            isEnabled(item.moduleId) &&
            canEnter(sectionKeyForItem(item)) &&
            (!item.managerOnly ||
              NAV_MANAGER_ROLES.includes(user?.role ?? '') ||
              (item.extraRoles?.includes(user?.role ?? '') ?? false)) &&
            (!item.personalAccountOnly || user?.isSharedAccount !== true) &&
            !item.hiddenForRoles?.includes(user?.role ?? '') &&
            (!item.onlyRoles || item.onlyRoles.includes(user?.role ?? '')),
        ),
      })).filter((group) => group.items.length > 0),
    [isEnabled, canEnter, user?.role, user?.isSharedAccount],
  );

  const showSettings = !SETTINGS_LINK.hiddenForRoles?.includes(user?.role ?? '');
  const menuItems = [...visibleGroups.flatMap((group) => group.items), ...(showSettings ? [SETTINGS_LINK] : [])];
  const currentSectionHref = sectionHrefFor(pathname, menuItems);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#121212] text-[#e5e2e1]">
        <div className="flex flex-col items-center gap-4">
          <LoaderCircle aria-hidden className="h-9 w-9 animate-spin text-secondary" />
          <div className="font-label-md text-label-md tracking-wider">VALIDANDO ACCESO...</div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null; // Will redirect in useEffect
  }

  return (
    <div className={`${isDark ? 'dark' : ''} min-h-screen bg-background text-foreground`}>
      <header className="viewport-anchored fixed top-0 z-50 flex h-stack-xl w-full items-center justify-between border-b border-border bg-surface-container px-4 2xl:px-margin-desktop">
        <div className="flex min-w-0 items-center">
          {/* Logo como enlace, no como h1: el h1 de cada pantalla es su título. */}
          <Link href="/dashboard" aria-label="ChefChek, ir al inicio" className="font-display text-xl font-extrabold uppercase tracking-tight text-primary">
            CHEFCHEK
          </Link>
          <HeaderNavMenus
            groups={visibleGroups}
            settings={showSettings ? SETTINGS_LINK : null}
            currentHref={currentSectionHref}
            incidentsHref={INCIDENTS_HREF}
          />
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {/* Nombre y rol solo en pantallas anchas: por debajo no caben junto al menú. */}
          <div className="mr-1 hidden max-w-44 text-right 2xl:block">
            {user?.name && <p className="truncate font-body-md text-body-md text-on-surface">{user.name}</p>}
            {user?.role && <p className="truncate text-xs text-on-surface-variant">{roleLabel(user.role)}</p>}
          </div>
          {(() => {
            const avatarClass =
              'w-10 h-10 rounded-full bg-surface-variant flex items-center justify-center overflow-hidden border border-outline-variant text-sm font-medium text-on-surface-variant';
            const avatarContent = user?.avatarUrl ? (
              <Image alt="" width={40} height={40} className="h-full w-full object-cover" src={user.avatarUrl} />
            ) : (
              getInitials(user?.name) || <User aria-hidden className="h-5 w-5" />
            );
            // Solo es un control cuando lleva a Ajustes; si no, es una imagen de identidad.
            return showSettings ? (
              <Link href={SETTINGS_LINK.href} aria-label={`Ajustes de ${user?.name ?? 'la cuenta'}`} className={`${avatarClass} hover:border-secondary`}>
                {avatarContent}
              </Link>
            ) : (
              <div className={avatarClass}>{avatarContent}</div>
            );
          })()}
          <HeaderNotifications
            notifications={notifications}
            unreadCount={unreadCount}
            markAsRead={markAsRead}
            markAllAsRead={markAllAsRead}
          />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="flex h-11 w-11 items-center justify-center rounded-md text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface"
          >
            {isDark ? <Sun aria-hidden className="h-5 w-5" /> : <Moon aria-hidden className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={logout}
            aria-label="Cerrar sesión"
            className="flex h-11 w-11 items-center justify-center rounded-md text-on-surface-variant hover:bg-error/10 hover:text-error"
          >
            <LogOut aria-hidden className="h-[22px] w-[22px]" />
          </button>
          {/* Hasta xl los desplegables no caben: un único «Menú» con todas las secciones. */}
          <button
            type="button"
            onClick={toggleMenu}
            aria-expanded={showMobileMenu}
            className="ml-1 hidden min-h-[44px] items-center gap-2 rounded-md border border-border px-3 text-sm font-medium text-on-surface hover:bg-on-surface/10 md:flex xl:hidden"
          >
            <Menu aria-hidden className="h-5 w-5" />
            Menú
            <TeamIncidentsBadge />
          </button>
        </div>
      </header>

      {/* Main content wrapper with bottom padding on mobile to clear fixed bottom nav */}
      {/* Con el asistente, más hueco abajo en móvil: su botón flotante no tapa lo último de la página. */}
      <main className={`pt-16 md:pb-8 min-h-screen ${showAssistant ? 'pb-40' : 'pb-28'}`}>
        {children}
      </main>

      {showMobileMenu && (
        <MainMenuPanel
          groups={visibleGroups}
          settings={showSettings ? SETTINGS_LINK : null}
          currentHref={currentSectionHref}
          incidentsHref={INCIDENTS_HREF}
          onClose={closeMenu}
        />
      )}

      <MobileBottomNav
        pathname={pathname}
        candidates={menuItems}
        audience={usageAudience(user)}
        moreOpen={showMobileMenu}
        onToggleMore={toggleMenu}
        moreButtonRef={moreButtonRef}
      />

      {showAssistant && !pathname.startsWith('/dashboard/asistente') && <AssistantFloatingWidget />}
    </div>
  );
}
