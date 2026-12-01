import { assertTenantIsolation } from "./backup-tenant-isolation.util";
import { BackupIntrospectionService } from "./backup-introspection.service";
import { BackupPayload } from "./dto/backup.dto";

describe("assertTenantIsolation", () => {
  const introspection = {
    hasColumn: jest.fn().mockResolvedValue(true),
    getAllFkEdges: jest.fn().mockResolvedValue([
      {
        fromTable: "products",
        fromCol: "categoryId",
        toTable: "categories",
        toCol: "id",
      },
    ]),
  } as unknown as BackupIntrospectionService;

  const run = (
    tables: string[],
    db: { count?: number; foreignLink?: boolean; superadmin?: boolean } = {},
  ) => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes("count(*)")) {
        return [{ count: db.count ?? 1 }];
      }
      const found = sql.includes("SUPERADMIN") ? db.superadmin : db.foreignLink;
      return found ? [{ found: 1 }] : [];
    });
    const payload = {
      data: Object.fromEntries(tables.map((t) => [t, [{ id: "1" }]])),
    } as unknown as BackupPayload;
    return assertTenantIsolation(
      { $queryRawUnsafe: query } as never,
      introspection,
      payload,
      tables,
      "t1",
    );
  };

  it("acepta una copia con datos solo del restaurante", async () => {
    await expect(run(["products", "users"])).resolves.toBeUndefined();
  });

  it("rechaza filas de otro restaurante", async () => {
    await expect(run(["products"], { count: 0 })).rejects.toThrow(
      "datos de otro restaurante (products)",
    );
  });

  it("rechaza enlaces a registros de otro restaurante", async () => {
    await expect(run(["products"], { foreignLink: true })).rejects.toThrow(
      "enlaza con datos de otro restaurante",
    );
  });

  it("rechaza cuentas de superadministrador", async () => {
    await expect(run(["users"], { superadmin: true })).rejects.toThrow(
      "superadministrador",
    );
  });

  it("rechaza tablas compartidas entre restaurantes", async () => {
    await expect(run(["tenants"])).rejects.toThrow("no permitidos (tenants)");
  });
});
