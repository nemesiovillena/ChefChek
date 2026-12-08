/** Carpeta de Bunny donde el script del servidor deja sus volcados. */
export const SERVER_DUMPS_FOLDER = "server-pg-dumps";

const HOUR_MS = 60 * 60 * 1000;
/** El servidor copia cada 6 h: 8 h dejan margen a un retraso puntual. */
export const MAX_COPY_AGE_MS = 8 * HOUR_MS;
/** Una copia que pesa menos del 70 % de lo habitual se considera anómala. */
export const MIN_SIZE_RATIO = 0.7;
/** Copias normales anteriores que definen el tamaño habitual. */
const BASELINE_COPIES = 7;
/** Margen ante relojes desajustados; más allá, la fecha no es creíble. */
const MAX_CLOCK_SKEW_MS = HOUR_MS;

const DUMP_NAME = /^chefchek-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\.dump$/;

export type ServerBackupState =
  | "OK"
  | "MISSING"
  | "STALE"
  | "SMALL"
  | "UNAVAILABLE"
  | "DISABLED";

export interface ServerCopy {
  createdAt: Date;
  sizeBytes: number;
  /** Tamaño acorde con las copias normales anteriores. */
  normalSize: boolean;
}

export interface ServerBackupReport {
  state: ServerBackupState;
  checkedAt: Date;
  /** Última copia de tamaño normal, aunque ya no sea reciente. */
  lastGoodAt: Date | null;
  /** De la más reciente a la más antigua. */
  copies: ServerCopy[];
}

/**
 * Fecha del volcado según su nombre, que el script escribe en UTC. Bunny
 * también da una fecha, pero sin zona horaria.
 */
export function parseDumpDate(name: string): Date | null {
  const match = DUMP_NAME.exec(name);
  if (!match) {
    return null;
  }
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  // Date.UTC convierte un 31 de febrero en marzo: eso no es una fecha válida.
  const isReal =
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute;
  return isReal ? date : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Evalúa los volcados. Solo las copias normales definen el tamaño habitual: si
 * contaran las anómalas, varias seguidas acabarían pasando por normales.
 */
export function evaluateServerBackups(
  files: { name: string; sizeBytes: number }[],
  now: Date,
): ServerBackupReport {
  const dated = files
    .map((file) => ({
      createdAt: parseDumpDate(file.name),
      sizeBytes: file.sizeBytes,
    }))
    .filter(
      (file): file is { createdAt: Date; sizeBytes: number } =>
        file.createdAt !== null &&
        file.createdAt.getTime() <= now.getTime() + MAX_CLOCK_SKEW_MS,
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const normalSizes: number[] = [];
  const copies = dated.map((file): ServerCopy => {
    const baseline = normalSizes.slice(-BASELINE_COPIES);
    const normalSize =
      file.sizeBytes > 0 &&
      (baseline.length === 0 ||
        file.sizeBytes >= median(baseline) * MIN_SIZE_RATIO);
    if (normalSize) {
      normalSizes.push(file.sizeBytes);
    }
    return { ...file, normalSize };
  });
  copies.reverse();

  const latest = copies[0];
  let state: ServerBackupState = "OK";
  if (!latest) {
    state = "MISSING";
  } else if (now.getTime() - latest.createdAt.getTime() > MAX_COPY_AGE_MS) {
    state = "STALE";
  } else if (!latest.normalSize) {
    state = "SMALL";
  }
  return {
    state,
    checkedAt: now,
    lastGoodAt: copies.find((copy) => copy.normalSize)?.createdAt ?? null,
    copies,
  };
}
