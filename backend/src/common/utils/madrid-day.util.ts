const MADRID_TZ = "Europe/Madrid";

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MADRID_TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Día `YYYY-MM-DD` que es en Madrid en ese instante. */
export function madridDayString(instant: Date): string {
  const p = Object.fromEntries(
    partsFormatter.formatToParts(instant).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

/** Minutos que Madrid va por delante de UTC en ese instante (60 en invierno, 120 en verano). */
function madridOffsetMinutes(instant: Date): number {
  const p = Object.fromEntries(
    partsFormatter.formatToParts(instant).map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return Math.round((asUtc - instant.getTime()) / 60000);
}

/**
 * Instante en que empieza el día `YYYY-MM-DD` en Madrid (las 00:00 de allí).
 * Devuelve undefined si la fecha no tiene ese formato.
 */
export function madridDayStart(day: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) {
    return undefined;
  }
  const midnightAsUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(midnightAsUtc)) {
    return undefined;
  }
  // Primera aproximación con el desfase de ese momento; se corrige una vez por
  // si el cambio de hora cae entre medias.
  let instant =
    midnightAsUtc - madridOffsetMinutes(new Date(midnightAsUtc)) * 60000;
  instant = midnightAsUtc - madridOffsetMinutes(new Date(instant)) * 60000;
  return new Date(instant);
}

/** Último milisegundo del día `YYYY-MM-DD` en Madrid. */
export function madridDayEnd(day: string): Date | undefined {
  const start = madridDayStart(day);
  if (!start) {
    return undefined;
  }
  // El día siguiente en calendario; el desfase lo resuelve madridDayStart.
  const [y, mo, d] = day.split("-").map(Number);
  const nextDay = new Date(Date.UTC(y, mo - 1, d + 1))
    .toISOString()
    .slice(0, 10);
  return new Date(madridDayStart(nextDay)!.getTime() - 1);
}
