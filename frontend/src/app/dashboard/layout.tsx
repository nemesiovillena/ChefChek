'use client';

import { useAuth } from '@/contexts/auth.context';
import { humanizePeriodKeys } from '@/lib/sicted-types';
import Image from 'next/image';
import { useRouter, usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, ChevronDown, ChevronUp, LayoutGrid, LoaderCircle, LogOut, User, X } from 'lucide-react';
import { useWebSocketNotifications } from '@/hooks/use-websocket';
import { resolveNotificationRoute } from '@/lib/notification-routes';
import { useModules } from '@/features/modules/hooks/use-modules';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';
import { AssistantFloatingWidget } from '@/components/assistant/assistant-floating-widget';
import { TeamIncidentsBadge } from '@/components/team-incidents-badge';
import {
  SETTINGS_LINK,
  NAV_GROUPS,
  MOBILE_NAV,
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
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAllNotifications, setShowAllNotifications] = useState(false);
  /** Which desktop category dropdown (Cocina/Almacén/...) is open, if any. */
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  /** Mobile-only "Más" drawer, grouping every category in one sheet. */
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  // El menú «Más» se cierra con Escape y devuelve el foco al botón que lo abrió.
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const focusOnMount = useCallback((el: HTMLDivElement | null) => el?.focus(), []);
  const closeMobileMenu = () => {
    setShowMobileMenu(false);
    moreButtonRef.current?.focus();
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

  useEffect(() => {
    if (!openGroup) return;
    const close = () => setOpenGroup(null);
    document.addEventListener('click', close, { capture: true });
    return () => document.removeEventListener('click', close, { capture: true });
  }, [openGroup]);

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
            !item.hiddenForRoles?.includes(user?.role ?? ''),
        ),
      })).filter((group) => group.items.length > 0),
    [isEnabled, canEnter, user?.role, user?.isSharedAccount],
  );

  const showSettings = !SETTINGS_LINK.hiddenForRoles?.includes(user?.role ?? '');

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
      {/* Top Navigation Shell */}
      <header className="viewport-anchored fixed top-0 w-full z-50 bg-surface-container flex justify-between items-center px-4 2xl:px-margin-desktop h-stack-xl border-b border-border">
        <div className="flex items-center gap-gutter">
          {/* Logo como enlace, no como h1: el h1 de cada pantalla es su título. */}
          <Link href="/dashboard" className="font-display text-display tracking-tight text-primary uppercase">CHEFCHEK</Link>
        </div>
        <div className="hidden md:flex items-center gap-3 2xl:gap-stack-lg ml-3 2xl:ml-gutter">
          {visibleGroups.map((group) => (
            <div key={group.title} className="relative shrink-0">
              <button
                onClick={() => setOpenGroup(openGroup === group.title ? null : (group.title ?? null))}
                className="font-label-md text-label-md text-on-surface-variant cursor-pointer hover:text-primary transition-colors pb-1 flex items-center gap-1 uppercase whitespace-nowrap"
              >
                {group.title}
                {group.items.some((item) => item.href === INCIDENTS_HREF) && <TeamIncidentsBadge />}
                {openGroup === group.title ? <ChevronUp aria-hidden className="h-4 w-4 max-lg:hidden!" /> : <ChevronDown aria-hidden className="h-4 w-4 max-lg:hidden!" />}
              </button>
              {openGroup === group.title && (
                <div className="absolute top-8 left-0 w-56 bg-surface-container-high border border-border rounded-lg shadow-xl z-50 overflow-hidden p-2">
                  {group.items.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setOpenGroup(null)}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-on-surface-variant hover:bg-surface-variant hover:text-primary rounded-md transition-colors"
                    >
                      {item.icon && <item.icon aria-hidden className="h-[18px] w-[18px]" />}
                      {item.label}
                      {item.href === INCIDENTS_HREF && <TeamIncidentsBadge className="ml-auto" />}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ))}
          {showSettings && <Link
            href={SETTINGS_LINK.href}
            className="font-label-md text-label-md text-on-surface-variant cursor-pointer hover:text-primary transition-colors pb-1 whitespace-nowrap shrink-0 hidden lg:block"
          >
            {SETTINGS_LINK.label.toUpperCase()}
          </Link>}
        </div>
        <div className="flex items-center gap-stack-md shrink-0">
          {/* Nombre/rol solo desde xl y truncado: por debajo el menú ocupa el ancho y empujaba fuera el botón de cerrar sesión */}
          <div className="text-right hidden sm:block md:hidden xl:block max-w-44">
            {/* Sin usuario cargado no se muestra nada: antes salía un nombre y un rol de ejemplo. */}
            {user?.role && (
              <p className="font-label-sm text-label-sm text-on-surface-variant truncate">{user.role.replace('_', ' ').toUpperCase()}</p>
            )}
            {user?.name && <p className="font-body-md text-body-md text-primary truncate">{user.name}</p>}
          </div>
          {(() => {
            const avatarClass =
              'w-10 h-10 rounded-full bg-surface-variant flex items-center justify-center overflow-hidden border border-outline-variant text-sm font-medium text-on-surface-variant';
            const avatarContent = user?.avatarUrl ? (
              <Image
                alt=""
                width={40}
                height={40}
                className="object-cover w-full h-full"
                src={user.avatarUrl}
              />
            ) : (
              getInitials(user?.name) || <User aria-hidden className="h-5 w-5" />
            );
            // Solo es un control cuando lleva a Ajustes; si no, es una imagen de identidad.
            return showSettings ? (
              <Link
                href={SETTINGS_LINK.href}
                aria-label="Ajustes"
                className={`${avatarClass} hover:border-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
              >
                {avatarContent}
              </Link>
            ) : (
              <div className={avatarClass}>{avatarContent}</div>
            );
          })()}
          <button
            type="button"
            onClick={() => setShowNotifications(!showNotifications)}
            className="hidden lg:flex relative text-on-surface-variant hover:text-primary cursor-pointer active:scale-95 duration-200 p-1 items-center justify-center"
            title="Notificaciones"
            aria-label={unreadCount > 0 ? `Notificaciones, ${unreadCount} sin leer` : 'Notificaciones'}
            aria-expanded={showNotifications}
          >
            <Bell aria-hidden className="h-[22px] w-[22px]" />
            {unreadCount > 0 && (
              <span aria-hidden className="absolute -top-1 -right-1 bg-error text-on-error text-[11px] font-bold rounded-full min-w-5 h-5 px-1 flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
          {showNotifications && (
            <div className="hidden lg:block absolute right-4 sm:right-16 top-14 w-72 sm:w-80 bg-surface-container-high rounded-lg shadow-xl border border-border z-50">
              <div className="p-3 border-b border-border flex justify-between items-center">
                <h3 className="text-xs font-semibold text-primary uppercase tracking-wider">Notificaciones</h3>
                <button
                  onClick={markAllAsRead}
                  className="text-secondary text-[11px] hover:underline cursor-pointer"
                >
                  Marcar todas
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto">
                {(() => {
                  const visibleNotifications = showAllNotifications
                    ? notifications
                    : notifications.filter((notif) => !notif.read);
                  return visibleNotifications.length === 0 ? (
                    <p className="p-4 text-center text-on-surface-variant text-xs">
                      {showAllNotifications ? 'No hay notificaciones' : 'No hay notificaciones sin leer'}
                    </p>
                  ) : (
                    visibleNotifications.slice(0, showAllNotifications ? 20 : 5).map((notif) => (
                      <div
                        key={notif.id}
                        onClick={() => {
                          markAsRead(notif.id);
                          const route = resolveNotificationRoute(notif.entityType, notif.entityId);
                          if (route) {
                            setShowNotifications(false);
                            router.push(route);
                          }
                        }}
                        className={`p-2.5 border-b border-border hover:bg-surface-variant transition-colors cursor-pointer ${!notif.read ? 'bg-surface-container-low' : ''}`}
                      >
                        <p className="text-xs text-primary font-medium">{notif.title}</p>
                        <p className="text-[11px] text-on-surface-variant mt-0.5 leading-snug">{notif.entityType === 'CHECKLIST_RUN' ? humanizePeriodKeys(notif.message) : notif.message}</p>
                        <p className="text-[11px] text-on-surface-variant opacity-75 mt-0.5">
                          {new Date(notif.createdAt).toLocaleTimeString()}
                        </p>
                      </div>
                    ))
                  );
                })()}
              </div>
              <button
                onClick={() => setShowAllNotifications((prev) => !prev)}
                className="w-full p-2 text-center text-secondary text-[11px] hover:underline cursor-pointer border-t border-border"
              >
                {showAllNotifications ? 'Ver no leídas' : 'Ver todas'}
              </button>
            </div>
          )}
          <button
            onClick={toggleTheme}
            className="text-on-surface-variant hover:text-primary cursor-pointer active:scale-95 duration-200 ml-1 p-1 flex items-center justify-center"
            title={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
          >
            {isDark ? (
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5 hover:rotate-90 transition-transform duration-500">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v2.25m0 13.5V21M4.95 4.95l1.59 1.59m10.91 10.91l1.59 1.59M3 12h2.25m13.5 0H21M5.97 18.03l1.59-1.59m10.91-10.91l1.59-1.59M12 8.25a3.75 3.75 0 100 7.5 3.75 3.75 0 000-7.5z" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5 hover:-rotate-12 transition-transform duration-300">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z" />
              </svg>
            )}
          </button>
          <button
            type="button"
            onClick={logout}
            className="text-on-surface-variant hover:text-error cursor-pointer active:scale-95 duration-200 ml-2 p-1 flex items-center justify-center"
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
          >
            <LogOut aria-hidden className="h-[22px] w-[22px]" />
          </button>
        </div>
      </header>

      {/* Main content wrapper with bottom padding on mobile to clear fixed bottom nav */}
      {/* Con el asistente, más hueco abajo en móvil: su botón flotante no tapa lo último de la página. */}
      <main className={`pt-16 md:pb-8 min-h-screen ${showAssistant ? 'pb-40' : 'pb-28'}`}>
        {children}
      </main>

      {/* Mobile "Más" Menu Overlay & Drawer */}
      {showMobileMenu && (
        <>
          <div
            className="fixed inset-0 bg-black/60 z-40 md:hidden"
            onClick={() => setShowMobileMenu(false)}
          />
          <div
            ref={focusOnMount}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Menú principal"
            onKeyDown={(e) => { if (e.key === 'Escape') closeMobileMenu(); }}
            className="focus:outline-none viewport-anchored fixed bottom-16 left-3 right-3 z-50 max-h-[70vh] bg-surface-container-high border border-border rounded-2xl p-4 shadow-2xl overflow-y-auto md:hidden animate-in fade-in slide-in-from-bottom-3 duration-200">
            <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-border">
              <span className="text-xs font-bold text-primary uppercase tracking-wider">Menú principal</span>
              <button
                type="button"
                onClick={closeMobileMenu}
                aria-label="Cerrar menú"
                className="text-on-surface-variant hover:text-primary p-1 flex items-center justify-center cursor-pointer"
              >
                <X aria-hidden className="h-[18px] w-[18px]" />
              </button>
            </div>
            <div className="space-y-3.5">
              {visibleGroups.map((group) => (
                <div key={group.title} className="space-y-1">
                  {group.title && (
                    <p className="text-[11px] text-on-surface-variant uppercase tracking-wider font-semibold px-2 py-0.5">
                      {group.title}
                    </p>
                  )}
                  <div className="grid grid-cols-1 gap-0.5">
                    {group.items.map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setShowMobileMenu(false)}
                        className="flex items-center gap-3 px-3 py-2 text-xs text-on-surface-variant hover:bg-surface-variant hover:text-primary rounded-lg transition-colors active:bg-surface-variant"
                      >
                        {item.icon && <item.icon aria-hidden className="h-[18px] w-[18px] text-secondary" />}
                        <span className="font-medium">{item.label}</span>
                        {item.href === INCIDENTS_HREF && <TeamIncidentsBadge className="ml-auto" />}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
              {showSettings && <div className="border-t border-border pt-1.5">
                <Link
                  href={SETTINGS_LINK.href}
                  onClick={() => setShowMobileMenu(false)}
                  className="flex items-center gap-3 px-3 py-2 text-xs text-on-surface-variant hover:bg-surface-variant hover:text-primary rounded-lg transition-colors active:bg-surface-variant"
                >
                  {SETTINGS_LINK.icon && <SETTINGS_LINK.icon aria-hidden className="h-[18px] w-[18px] text-secondary" />}
                  <span className="font-medium">{SETTINGS_LINK.label}</span>
                </Link>
              </div>}
            </div>
          </div>
        </>
      )}

      {/* Sleek, Compact Bottom Nav Shell for Mobile */}
      <nav className="viewport-anchored fixed bottom-0 left-0 right-0 z-50 flex justify-around items-center h-16 px-2 pb-safe bg-surface-container-high/95 backdrop-blur-md border-t border-border/80 shadow-lg md:hidden">
        {MOBILE_NAV.filter(
          (item) => isEnabled(item.moduleId) && canEnter(sectionKeyForItem(item)),
        ).map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="flex flex-col items-center justify-center text-on-surface-variant hover:text-primary active:scale-95 transition-all duration-200 py-1.5 px-2"
          >
            {item.icon && <item.icon aria-hidden className="h-[22px] w-[22px]" />}
            <span className="text-[11px] font-medium tracking-tight mt-0.5">{item.label}</span>
          </Link>
        ))}
        <button
          ref={moreButtonRef}
          type="button"
          onClick={() => setShowMobileMenu(!showMobileMenu)}
          aria-expanded={showMobileMenu}
          className="relative flex flex-col items-center justify-center text-on-surface-variant hover:text-primary active:scale-95 transition-all duration-200 py-1.5 px-2 cursor-pointer"
        >
          <LayoutGrid aria-hidden className="h-[22px] w-[22px]" />
          <TeamIncidentsBadge className="absolute -top-0.5 right-0" />
          <span className="text-[11px] font-medium tracking-tight mt-0.5">Más</span>
        </button>
      </nav>

      {showAssistant && <AssistantFloatingWidget />}
    </div>
  );
}
