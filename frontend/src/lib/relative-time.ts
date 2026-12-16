/** "hace 3 días", "hace 2 h", "ahora mismo": relativo y en español. */
export function relativeTime(when: string | Date, now = Date.now()): string {
  const min = Math.floor((now - new Date(when).getTime()) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `hace ${d} día${d > 1 ? 's' : ''}`;
  const mo = Math.floor(d / 30);
  return `hace ${mo} mes${mo > 1 ? 'es' : ''}`;
}

/** "hace 2 h · 15 dic, 16:40": cuánto hace y cuándo fue exactamente. */
export function relativeTimeWithDate(when: string | Date, now = Date.now()): string {
  const date = new Date(when).toLocaleString('es-ES', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${relativeTime(when, now)} · ${date}`;
}
