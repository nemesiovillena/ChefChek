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
