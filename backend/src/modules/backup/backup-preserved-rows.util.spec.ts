import {
  restorePreservedRows,
  setAsidePreservedRows,
} from "./backup-preserved-rows.util";
import { BackupIntrospectionService } from "./backup-introspection.service";

describe("Filas que se conservan al restaurar", () => {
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
        edge("sessions", "userId", "users"),
        edge("push_deliveries", "subscriptionId", "push_subscriptions"),
        edge("push_subscriptions", "userId", "users"),
        edge(
          "backup_destination_uploads",
          "destinationId",
          "backup_destinations",
        ),
        edge("backup_destination_uploads", "tenantId", "tenants"),
        edge("backup_destinations", "tenantId", "tenants"),
        edge("recipes", "tenantId", "tenants"),
      ]),
  } as unknown as BackupIntrospectionService;
  const run = async (tablesToTouch: string[]) => {
    const tx = { $executeRawUnsafe: jest.fn() };
    const preserved = await setAsidePreservedRows(
      tx,
      introspection,
      tablesToTouch,
    );
    return { tx, preserved };
  };

  it("aparta las sesiones y los avisos al móvil al restaurar usuarios", async () => {
    const { tx, preserved } = await run(["users", "recipes"]);

    // Padres antes que hijos: la suscripción antes que sus envíos.
    expect(preserved.map((p) => p.table)).toEqual([
      "push_subscriptions",
      "sessions",
      "push_deliveries",
    ]);
    expect(tx.$executeRawUnsafe).toHaveBeenCalledWith(
      'CREATE TEMP TABLE "restore_keep_sessions" ON COMMIT DROP AS SELECT * FROM "sessions"',
    );
  });

  it("no aparta nada que no dependa de lo que se restaura", async () => {
    const { preserved } = await run(["recipes"]);
    expect(preserved).toEqual([]);
  });

  it("aparta los destinos de copias si se restauran los restaurantes", async () => {
    const { preserved } = await run(["tenants"]);
    expect(preserved.map((p) => p.table)).toEqual([
      "backup_destinations",
      "backup_destination_uploads",
    ]);
  });

  it("solo repone filas cuyo registro padre sigue existiendo, sin duplicar", async () => {
    const { preserved } = await run(["users"]);
    const tx = { $executeRawUnsafe: jest.fn() };

    await restorePreservedRows(tx, preserved);

    const sessionsSql = tx.$executeRawUnsafe.mock.calls
      .map(([sql]) => sql as string)
      .find((sql) => sql.startsWith('INSERT INTO "sessions"'));
    expect(sessionsSql).toBe(
      'INSERT INTO "sessions" SELECT k.* FROM "restore_keep_sessions" k WHERE (k."userId" IS NULL OR EXISTS (SELECT 1 FROM "users" p WHERE p."id" = k."userId")) ON CONFLICT DO NOTHING',
    );
  });
});
