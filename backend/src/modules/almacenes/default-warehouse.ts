/**
 * Almacén predeterminado del tenant («General»): destino de todo stock que no
 * indica almacén (albaranes sin almacén, Cuiner sin almacén configurado,
 * movimientos manuales). Como mucho uno por tenant (índice único parcial en
 * BD). Si el tenant aún no lo tiene (tenant creado tras la migración), se crea
 * al vuelo.
 *
 * Acepta el cliente de Prisma o el `tx` de una transacción interactiva, para
 * poder usarse dentro de las transacciones de stock.
 */
export const DEFAULT_WAREHOUSE_NAME = "General";

type WarehouseDb = {
  warehouse: {
    findFirst: (args: any) => Promise<{ id: string } | null>;
    create: (args: any) => Promise<{ id: string }>;
  };
};

export interface WarehouseOption {
  id: string;
  name: string;
  isDefault: boolean;
}

export async function resolveDefaultWarehouseId(
  db: WarehouseDb,
  tenantId: string,
): Promise<string> {
  const existing = await db.warehouse.findFirst({
    where: { tenantId, isDefault: true, deletedAt: null },
    select: { id: true },
  });
  if (existing) {
    return existing.id;
  }
  const created = await db.warehouse.create({
    data: {
      tenantId,
      name: DEFAULT_WAREHOUSE_NAME,
      isDefault: true,
      isActive: true,
    },
    select: { id: true },
  });
  return created.id;
}

/**
 * Almacenes activos para los selectores (albarán, stock del artículo), con el
 * predeterminado primero. Garantiza que el tenant tenga su «General».
 */
export async function listActiveWarehouseOptions(
  db: WarehouseDb & {
    warehouse: { findMany: (args: any) => Promise<WarehouseOption[]> };
  },
  tenantId: string,
): Promise<WarehouseOption[]> {
  await resolveDefaultWarehouseId(db, tenantId);
  return db.warehouse.findMany({
    where: { tenantId, isActive: true },
    select: { id: true, name: true, isDefault: true },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
  });
}
