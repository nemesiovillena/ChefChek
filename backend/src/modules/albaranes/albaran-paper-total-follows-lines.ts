/**
 * Cuándo el total de cabecera de un albarán leído por OCR debe seguir a sus
 * líneas al corregir una.
 *
 * El total del papel manda si trae algo que las líneas no reflejan (descuento
 * al pie, portes, tasas): entonces corregir una línea es lo que la hace cuadrar
 * con él. Pero si ese total es justo la suma de las líneas leídas, salió de
 * ellas: la IA lo calcula cuando no lo ve, o el papel solo suma importes. Si una
 * línea estaba mal leída (Trufas Alonso 14149: 723,30 por 223,30 y 1,315 kg por
 * 0,406 kg), el total arrastra el mismo error y debe moverse con la corrección.
 */

/** Margen de redondeo admitido, el mismo del aviso «No cuadra» y de Cuiner. */
export const TOTAL_TOLERANCE = 0.05;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface TotalsLine {
  quantity: unknown;
  unitPrice: unknown;
  vatPercent: unknown;
  totalPrice?: unknown;
  lineStatus?: unknown;
}

/**
 * Base, IVA y total desde las líneas, con la cuenta del total que se muestra
 * (frontend albaran-total-check.ts): base de línea = neto del papel si trae
 * descuento, si no cantidad × precio; IVA por tipo sobre la base redondeada.
 * Las líneas rechazadas no cuentan.
 */
export function totalsFromLines(lines: TotalsLine[]): {
  gross: number;
  base: number;
  vatTotal: number;
  total: number;
} {
  const baseByVat = new Map<number, number>();
  let gross = 0;
  for (const line of lines) {
    if (line.lineStatus === "RECHAZADO") {
      continue;
    }
    const lineGross = round2(Number(line.quantity) * Number(line.unitPrice));
    const net =
      line.totalPrice !== null && line.totalPrice !== undefined
        ? round2(Number(line.totalPrice))
        : null;
    // Neto con descuento: más cerca de 0 que el bruto (también en negativas).
    const base =
      net !== null && Math.abs(net) < Math.abs(lineGross) ? net : lineGross;
    const vat = Number(line.vatPercent) || 0;
    baseByVat.set(vat, (baseByVat.get(vat) ?? 0) + base);
    gross += lineGross;
  }
  let base = 0;
  let vatTotal = 0;
  for (const [vat, vatBase] of baseByVat) {
    const roundedBase = round2(vatBase);
    base += roundedBase;
    vatTotal += round2((roundedBase * vat) / 100);
  }
  return {
    gross: round2(gross),
    base: round2(base),
    vatTotal: round2(vatTotal),
    total: round2(base + vatTotal),
  };
}

/** Líneas tal como las leyó el OCR (ocrRawData.products). */
function ocrLines(ocrRawData: unknown): TotalsLine[] {
  const products = (ocrRawData as { products?: unknown } | null)?.products;
  if (!Array.isArray(products)) {
    return [];
  }
  return products.map((p) => ({
    quantity: p?.quantity,
    unitPrice: p?.unit_price,
    vatPercent: p?.vat_percent,
    totalPrice: p?.total_price ?? null,
  }));
}

/** Líneas de una foto con el IVA con que se crean (10 % si no se leyó). */
function photoLines(document: unknown): TotalsLine[] {
  return ocrLines(document).map((l) => ({
    ...l,
    vatPercent: l.vatPercent ?? 10,
  }));
}

/**
 * El total de una foto no es más que la suma de sus propias líneas (con IVA o
 * sin él): la IA lo calcula cuando el papel no trae total, o el papel solo
 * suma importes. Una foto sin total cuenta igual. Un total distinto es un pie
 * de verdad: el de un albarán de varias hojas (Makro) o uno con descuento o
 * portes al pie.
 */
function totalIsOwnLinesSum(document: {
  total_amount?: unknown;
  products?: unknown;
}): boolean {
  const paper = Number(document.total_amount);
  if (!(paper > 0)) {
    return true;
  }
  const lines = photoLines(document);
  if (lines.length === 0) {
    return false;
  }
  const t = totalsFromLines(lines);
  return (
    Math.abs(t.total - paper) <= TOTAL_TOLERANCE ||
    Math.abs(t.base - paper) <= TOTAL_TOLERANCE
  );
}

/**
 * Totales de un albarán subido en varias fotos cuando ninguna trae un pie
 * propio: son papeles distintos del mismo pedido (impreso y una nota a mano,
 * Frutas Candela 13007), y el total de la última foto solo cubre sus líneas.
 * El total es entonces la suma de todas las líneas con su IVA, y al rechazar
 * una línea repetida (la misma hoja fotografiada dos veces) el total la sigue.
 * null si alguna foto trae un pie de verdad: ese pie manda.
 */
export function multiPhotoTotalsFromLines(
  documents: { total_amount?: unknown; products?: unknown }[],
): {
  gross_amount: number;
  tax_base: number;
  vat_total: number;
  total_amount: number;
} | null {
  if (documents.length < 2 || !documents.every(totalIsOwnLinesSum)) {
    return null;
  }
  const t = totalsFromLines(documents.flatMap(photoLines));
  if (!(t.total > 0)) {
    return null;
  }
  return {
    gross_amount: t.gross,
    tax_base: t.base,
    vat_total: t.vatTotal,
    total_amount: t.total,
  };
}

/**
 * Cómo sigue el total de cabecera a las líneas: «total» (con IVA), «base» (el
 * papel solo suma importes, sin IVA, como Frutas Candela) o null si el total
 * es del papel y no se toca. Cuenta como salido de las líneas si cuadra con
 * las líneas antes de esta corrección o con las que leyó el OCR. Los abonos
 * (líneas en negativo) se quedan fuera: su papel imprime el total en positivo.
 */
export function paperTotalFollowsLines(albaran: {
  total: unknown;
  vatTotal?: unknown;
  ocrRawData?: unknown;
  lines?: TotalsLine[];
}): "total" | "base" | null {
  const paper = Number(albaran.total);
  if (!(paper > 0)) {
    return null;
  }
  const candidates = [albaran.lines ?? [], ocrLines(albaran.ocrRawData)];
  for (const lines of candidates) {
    if (lines.length === 0) {
      continue;
    }
    const t = totalsFromLines(lines);
    if (!(t.total > 0)) {
      continue;
    }
    if (Math.abs(t.total - paper) <= TOTAL_TOLERANCE) {
      return "total";
    }
    if (
      !(Number(albaran.vatTotal) > 0) &&
      Math.abs(t.base - paper) <= TOTAL_TOLERANCE
    ) {
      return "base";
    }
  }
  return null;
}

/** Cabecera del albarán recalculada desde sus líneas, según cómo las sigue. */
export function headerFromLines(
  lines: TotalsLine[],
  mode: "total" | "base",
): { grossAmount: number; base: number; vatTotal: number; total: number } {
  const t = totalsFromLines(lines);
  return mode === "total"
    ? {
        grossAmount: t.gross,
        base: t.base,
        vatTotal: t.vatTotal,
        total: t.total,
      }
    : { grossAmount: t.gross, base: t.base, vatTotal: 0, total: t.base };
}
