import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { MenuShareKeyDto, SetMenuShareDto } from "./dto/cuiner.dto";

/** Menús vendidos en este plazo: los de temporada dejan de salir solos. */
const RECENT_DAYS = 90;

interface ServedRow {
  menuTipo: string;
  menuProducto: string;
  producto: string;
  served: number;
}

/**
 * Reparto de los platos de cada menú: Cuiner manda uno por comensal, a 0 €,
 * aunque la ración se comparta. Aquí se dice cuántas personas comen de cada una.
 */
@Injectable()
export class CuinerMenuSharesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Menús vendidos con sus platos a 0 € y lo que resta cada uno. */
  async list(tenantId: string) {
    const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
    const [served, shares, maps] = await Promise.all([
      // Un ticket puede repetir el menú en varias líneas: se agrupa antes de
      // cruzarlo con sus platos para no contarlos dos veces.
      this.prisma.$queryRaw<ServedRow[]>`
        WITH menus AS (
          SELECT DISTINCT l."idVentasCab", l.tipo, l.producto
          FROM cuiner_sale_lines l
          LEFT JOIN cuiner_dishes d
            ON d."tenantId" = l."tenantId" AND d.tipo = l.tipo AND d.producto = l.producto
          WHERE l."tenantId" = ${tenantId} AND l.fecha >= ${since} AND NOT l.anulada
            AND (l.tipo = 'M' OR (l.tipo = 'P' AND d.familia LIKE 'MENU%'))
        )
        SELECT m.tipo AS "menuTipo", m.producto AS "menuProducto", l.producto,
               SUM(l.unidades)::float8 AS served
        FROM menus m
        JOIN cuiner_sale_lines l
          ON l."tenantId" = ${tenantId} AND l."idVentasCab" = m."idVentasCab"
        WHERE l.tipo = 'P' AND NOT l.anulada AND l.base = 0
        GROUP BY 1, 2, 3
        HAVING SUM(l.unidades) > 0
        ORDER BY 4 DESC`,
      this.prisma.cuinerMenuDishShare.findMany({ where: { tenantId } }),
      this.prisma.cuinerDishMap.findMany({
        where: { tenantId, tipo: "P" },
        select: { producto: true, recipeId: true },
      }),
    ]);

    // Un reparto guardado se sigue viendo aunque el menú ya no se venda.
    const key = (r: Omit<ServedRow, "served">) =>
      `${r.menuTipo}|${r.menuProducto}|${r.producto}`;
    const seen = new Set(served.map(key));
    const rows: ServedRow[] = [
      ...served,
      ...shares
        .filter((s) => !seen.has(key(s)))
        .map((s) => ({ ...s, served: 0 })),
    ];
    const shareOf = new Map(shares.map((s) => [key(s), s]));
    const usualOf = new Map(maps.map((m) => [m.producto, m.recipeId]));

    const recipeIds = [
      ...shares.map((s) => s.recipeId),
      ...maps.flatMap((m) => (m.recipeId ? [m.recipeId] : [])),
    ];
    const [dishes, recipes] = await Promise.all([
      this.prisma.cuinerDish.findMany({
        where: { tenantId, tipo: { in: ["P", "M"] } },
        select: { tipo: true, producto: true, nombre: true },
      }),
      this.prisma.recipe.findMany({
        where: { tenantId, deletedAt: null, id: { in: recipeIds } },
        select: { id: true, name: true },
      }),
    ]);
    const nameOf = new Map(
      dishes.map((d) => [`${d.tipo}|${d.producto}`, d.nombre]),
    );
    const recipeOf = new Map(recipes.map((r) => [r.id, r]));

    const menus = new Map<
      string,
      {
        tipo: string;
        producto: string;
        nombre: string;
        dishes: {
          producto: string;
          nombre: string;
          served: number;
          share: {
            recipe: { id: string; name: string };
            people: number;
          } | null;
          usualRecipe: { id: string; name: string } | null;
        }[];
      }
    >();
    for (const row of rows) {
      const menuKey = `${row.menuTipo}|${row.menuProducto}`;
      const menu = menus.get(menuKey) ?? {
        tipo: row.menuTipo,
        producto: row.menuProducto,
        nombre: nameOf.get(menuKey) ?? row.menuProducto,
        dishes: [],
      };
      const share = shareOf.get(key(row));
      const recipe = share && recipeOf.get(share.recipeId);
      menu.dishes.push({
        producto: row.producto,
        nombre: nameOf.get(`P|${row.producto}`) ?? row.producto,
        served: row.served,
        share: share && recipe ? { recipe, people: share.people } : null,
        usualRecipe: recipeOf.get(usualOf.get(row.producto) ?? "") ?? null,
      });
      menus.set(menuKey, menu);
    }
    return [...menus.values()];
  }

  async set(tenantId: string, dto: SetMenuShareDto) {
    const [recipe, dishes] = await Promise.all([
      this.prisma.recipe.findFirst({
        where: { id: dto.recipeId, tenantId, deletedAt: null },
        select: { id: true },
      }),
      this.prisma.cuinerDish.count({
        where: {
          tenantId,
          OR: [
            { tipo: dto.menuTipo, producto: dto.menuProducto },
            { tipo: "P", producto: dto.producto },
          ],
        },
      }),
    ]);
    if (!recipe) {
      throw new NotFoundException("Receta no encontrada");
    }
    if (dishes !== 2) {
      throw new BadRequestException(
        "El menú o el plato no está en la carta de Cuiner sincronizada",
      );
    }
    const { recipeId, people, ...dish } = dto;
    return this.prisma.cuinerMenuDishShare.upsert({
      where: {
        tenantId_menuTipo_menuProducto_producto: { tenantId, ...dish },
      },
      create: { tenantId, ...dish, recipeId, people },
      update: { recipeId, people },
    });
  }

  async remove(
    tenantId: string,
    { menuTipo, menuProducto, producto }: MenuShareKeyDto,
  ) {
    const { count } = await this.prisma.cuinerMenuDishShare.deleteMany({
      where: { tenantId, menuTipo, menuProducto, producto },
    });
    return { removed: count };
  }
}
