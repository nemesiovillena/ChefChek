import { Ban, CalendarDays, ChartLine, ChartScatter, ClipboardList, Landmark, PiggyBank, Receipt, type LucideIcon } from 'lucide-react';

/**
 * Secciones de Gestión. Es la única lista: de ella salen las pestañas de
 * Gestión y el menú principal, así los dos enseñan lo mismo con el mismo nombre.
 */
export const GESTION_SECTIONS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/dashboard/gestion', label: 'Panel de cifras', icon: ChartLine },
  { href: '/dashboard/gestion/rentabilidad', label: 'Costes y márgenes', icon: PiggyBank },
  { href: '/dashboard/gestion/menu-engineering', label: 'Rentabilidad de la carta', icon: ChartScatter },
  { href: '/dashboard/gestion/calendario', label: 'Calendario', icon: CalendarDays },
  { href: '/dashboard/gestion/resultados', label: 'Resultados', icon: Landmark },
  { href: '/dashboard/gestion/informes', label: 'Informes', icon: ClipboardList },
  { href: '/dashboard/gestion/tickets', label: 'Tickets', icon: Receipt },
  { href: '/dashboard/gestion/anulaciones', label: 'Anulaciones', icon: Ban },
];
