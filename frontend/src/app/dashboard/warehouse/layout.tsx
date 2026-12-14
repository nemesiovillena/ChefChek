import type { Metadata } from 'next';

// Título propio en la pestaña del navegador y en el historial.
export const metadata: Metadata = { title: 'Almacenes e inventario' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
