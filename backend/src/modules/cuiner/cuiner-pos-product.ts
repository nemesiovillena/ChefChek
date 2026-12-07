import { Prisma } from "@prisma/client";
import { CatalogDishDto } from "./dto/cuiner.dto";

/** Origen de los productos que envía el conector de Cuiner al catálogo del TPV. */
export const CUINER_POS_SOURCE = "CUINER";

/** Tipos de la carta de Cuiner que pueden salir en la web: platos y menús. */
const WEB_TYPES = new Set(["P", "M"]);

type PosProductFields = Omit<
  Prisma.PosProductUncheckedCreateInput,
  "id" | "tenantId" | "source" | "type" | "code" | "createdAt" | "syncedAt"
>;

/**
 * Datos del catálogo genérico del TPV para un plato de la carta de Cuiner, o
 * null si su tipo no va a la web (ingredientes y modificadores).
 *
 * `update` solo lleva lo que el conector ha enviado: un conector antiguo no
 * manda precios ni marcas, y no debe borrar los que ya hay.
 */
export function cuinerDishToPosProduct(
  d: CatalogDishDto,
): { create: PosProductFields; update: Partial<PosProductFields> } | null {
  if (!WEB_TYPES.has(d.tipo)) {
    return null;
  }
  const update: Partial<PosProductFields> = { name: d.nombre };
  if (d.familia !== undefined) {
    update.family = d.familia;
  }
  if (d.precios !== undefined) {
    update.prices = pricesOf(d.precios);
  }
  if (d.peso !== undefined) {
    update.byWeight = d.peso;
  }
  if (d.precioLibre !== undefined) {
    update.openPrice = d.precioLibre;
  }
  if (d.ocultar !== undefined) {
    update.hidden = d.ocultar;
  }
  if (d.enCarta !== undefined) {
    update.inCatalog = d.enCarta;
  }
  return { create: { name: d.nombre, ...update }, update };
}

/** Solo las tarifas con precio: una tarifa vacía no es «gratis». */
function pricesOf(
  p: NonNullable<CatalogDishDto["precios"]>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(p).filter(([, v]) => typeof v === "number"),
  ) as Record<string, number>;
}
