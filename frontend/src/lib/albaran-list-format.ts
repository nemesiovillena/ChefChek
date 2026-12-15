/** Formatos del listado de albaranes, compartidos por la tabla y las tarjetas. */
export const formatAlbaranDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });

export const formatEuros = (amount: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount);
