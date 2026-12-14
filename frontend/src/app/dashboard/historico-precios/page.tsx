import { redirect } from 'next/navigation';

// El histórico pasó a ser una pestaña de Artículos; los enlaces viejos siguen valiendo.
export default function HistoricoPreciosPage() {
  redirect('/dashboard/articulos?vista=historico');
}
