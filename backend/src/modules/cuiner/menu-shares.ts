/** Reparto de un plato dentro de un menú: una ración de la receta cada `people`. */
export interface MenuShare {
  menuTipo: string;
  menuProducto: string;
  producto: string;
  recipeId: string;
  people: number;
}

/** Menús vendidos en un ticket, con sus comensales. */
export interface TicketMenu {
  idVentasCab: number;
  tipo: string;
  producto: string;
  unidades: number;
}

export interface MenuSharePart {
  recipeId: string;
  /** Raciones de la receta que salen. */
  portions: number;
}

const EPSILON = 1e-9;

/**
 * Separa de cada línea lo que va dentro de un menú. Solo cuentan los platos a
 * 0 € de un ticket con ese menú, y como mucho uno por comensal: lo que pase de
 * ahí se pidió aparte y descuenta como en la carta.
 */
export class MenuShares {
  private readonly byDish = new Map<string, MenuShare[]>();
  private readonly guests = new Map<string, number>();

  constructor(shares: MenuShare[], menus: TicketMenu[]) {
    for (const share of shares) {
      this.byDish.set(share.producto, [
        ...(this.byDish.get(share.producto) ?? []),
        share,
      ]);
    }
    for (const menu of menus) {
      for (const share of shares) {
        if (
          share.menuTipo === menu.tipo &&
          share.menuProducto === menu.producto
        ) {
          const key = this.key(menu.idVentasCab, share);
          this.guests.set(key, (this.guests.get(key) ?? 0) + menu.unidades);
        }
      }
    }
  }

  take(line: {
    idVentasCab: number;
    tipo: string;
    producto: string;
    unidades: number;
    base: number | null;
  }): { parts: MenuSharePart[]; rest: number } {
    let rest = line.unidades;
    const parts: MenuSharePart[] = [];
    if (line.tipo !== "P" || (line.base ?? 0) !== 0) {
      return { parts, rest };
    }
    for (const share of this.byDish.get(line.producto) ?? []) {
      const key = this.key(line.idVentasCab, share);
      const guests = this.guests.get(key) ?? 0;
      // Un ticket de anulación trae el menú y sus platos en negativo.
      const units =
        rest > 0
          ? Math.min(rest, Math.max(0, guests))
          : Math.max(rest, Math.min(0, guests));
      if (Math.abs(units) <= EPSILON) {
        continue;
      }
      this.guests.set(key, guests - units);
      parts.push({ recipeId: share.recipeId, portions: units / share.people });
      rest -= units;
    }
    return { parts, rest };
  }

  private key(idVentasCab: number, share: MenuShare): string {
    return [
      idVentasCab,
      share.menuTipo,
      share.menuProducto,
      share.producto,
    ].join("|");
  }
}
