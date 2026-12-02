import { findTablesLosingData } from "./backup-restore-guard.util";
import { BackupIntrospectionService } from "./backup-introspection.service";

describe("findTablesLosingData", () => {
  const edge = (fromTable: string, fromCol: string, toTable: string) => ({
    fromTable,
    fromCol,
    toTable,
    toCol: "id",
  });
  const introspection = {
    getFkEdges: jest
      .fn()
      .mockResolvedValue([
        edge("food_label_ingredient_lots", "foodLabelId", "food_labels"),
        edge("sessions", "userId", "users"),
        edge("push_subscriptions", "userId", "users"),
        edge("backup_destinations", "tenantId", "tenants"),
      ]),
    hasColumn: jest.fn().mockResolvedValue(true),
  } as unknown as BackupIntrospectionService;
  const check = (tables: string[], found: unknown[]) => {
    const db = { $queryRawUnsafe: jest.fn().mockResolvedValue(found) };
    const result = findTablesLosingData(
      db as never,
      introspection,
      tables,
      "TENANT",
      "t1",
    );
    return { db, result };
  };

  it("detecta filas que la copia no incluye y se borrarían en cascada", async () => {
    const { db, result } = check(["food_labels"], [{ found: 1 }]);
    await expect(result).resolves.toEqual(["food_label_ingredient_lots"]);
    expect(db.$queryRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('"tenantId" = $1'),
      "t1",
    );
  });

  it("permite restaurar si no hay filas que perder", async () => {
    await expect(check(["food_labels"], []).result).resolves.toEqual([]);
  });

  it("permite restaurar si la copia incluye la tabla hija", async () => {
    const { db, result } = check(
      ["food_labels", "food_label_ingredient_lots"],
      [{ found: 1 }],
    );
    await expect(result).resolves.toEqual([]);
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it("no bloquea por las tablas que la restauración aparta y repone", async () => {
    await expect(
      check(["users", "tenants"], [{ found: 1 }]).result,
    ).resolves.toEqual([]);
  });
});
