import { Test, TestingModule } from "@nestjs/testing";
import { AppModule } from "../../src/app.module";
import { PrismaService } from "../../src/common/services/prisma.service";
import { InventoryService } from "../../src/modules/almacenes/inventory.service";
import { InventoryRecipesService } from "../../src/modules/almacenes/inventory-recipes.service";

/** Platos elaborados en el inventario, contra Postgres real. */
describe("E2E - Platos elaborados en el inventario", () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let inventories: InventoryService;
  let recipes: InventoryRecipesService;
  let tenantId: string;
  let userId: string;
  let freezer: string;
  let fridge: string;
  let jarrete: string;
  let sinPeso: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    inventories = moduleRef.get(InventoryService, { strict: false });
    recipes = moduleRef.get(InventoryRecipesService, { strict: false });
    tenantId = (
      await prisma.tenant.create({
        data: { name: "Elaborados", slug: `e2e-elaborados-${Date.now()}` },
      })
    ).id;
    userId = (
      await prisma.user.create({
        data: {
          tenantId,
          email: `elaborados-${Date.now()}@test.local`,
          name: "Ana",
          passwordHash: "x",
          role: "ADMIN",
        } as any,
      })
    ).id;
    const warehouse = async (name: string, isDefault: boolean) =>
      (
        await prisma.warehouse.create({
          data: { tenantId, name, isDefault } as any,
        })
      ).id;
    fridge = await warehouse("General", true);
    freezer = await warehouse("Congelador 1", false);
    // 28 raciones de 450 g que cuestan 252 €: 9 € la ración.
    jarrete = (
      await prisma.recipe.create({
        data: {
          tenantId,
          name: "Jarrete",
          portions: 28,
          portionSize: 450,
          totalYieldWeight: 12600,
          totalCost: 252,
        },
      })
    ).id;
    sinPeso = (
      await prisma.recipe.create({
        data: { tenantId, name: "Tarta", portions: 8, totalCost: 16 },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.$executeRaw`DELETE FROM users WHERE "tenantId" = ${tenantId}`;
    await prisma.$executeRaw`DELETE FROM tenants WHERE id = ${tenantId}`;
    await prisma.$disconnect();
    await moduleRef.close();
  });

  const openIn = async (warehouseId: string) =>
    (await inventories.create(tenantId, userId, { warehouseId })).id;
  const add = (inventoryId: string, recipeId: string, dto: object) =>
    recipes.addEntry(tenantId, userId, inventoryId, recipeId, dto);

  it("cuenta por raciones o kilos, valora y deja el valor fijo al cerrar", async () => {
    const id = await openIn(freezer);
    await add(id, jarrete, { portions: 10 });
    // 4,5 kg de elaborado son 10 raciones de 450 g.
    await add(id, jarrete, { kilos: 4.5 });
    const wrong = await add(id, jarrete, { portions: 99 });
    await recipes.deleteEntry(tenantId, id, wrong.entryId);

    const detail = await inventories.findOne(tenantId, id);
    expect(detail.recipes).toEqual([
      expect.objectContaining({
        recipeName: "Jarrete",
        counted: 20,
        value: 180,
      }),
    ]);
    expect(detail.countedValue).toBe(180);
    expect(detail.countedRecipes).toBe(1);

    const closed = await inventories.complete(tenantId, id);
    expect(closed.data).toMatchObject({ totalValue: 180, recipes: 1 });

    // Si la receta se encarece, lo cerrado vale lo mismo.
    await prisma.recipe.update({
      where: { id: jarrete },
      data: { totalCost: 560 },
    });
    const after = await inventories.findOne(tenantId, id);
    expect(after.recipes[0]).toMatchObject({ unitCost: 9, value: 180 });
    await prisma.recipe.update({
      where: { id: jarrete },
      data: { totalCost: 252 },
    });
    await expect(add(id, jarrete, { portions: 1 })).rejects.toThrow(
      "ya está cerrado",
    );
  });

  it("el siguiente inventario del almacén lo recuerda; en otro avisa de lo ya contado", async () => {
    const same = await openIn(freezer);
    const detail = await inventories.findOne(tenantId, same);
    expect(detail.recipes).toEqual([
      expect.objectContaining({ recipeId: jarrete, counted: null }),
    ]);
    // Sin contar nada no se puede cerrar.
    await expect(inventories.complete(tenantId, same)).rejects.toThrow(
      "No hay nada contado",
    );

    const other = await openIn(fridge);
    expect((await inventories.findOne(tenantId, other)).recipes).toEqual([]);
    const list = await recipes.candidates(tenantId, other);
    expect(list.find((r) => r.recipeId === jarrete)).toMatchObject({
      unitCost: 9,
      portionGrams: 450,
      elsewhere: [{ warehouse: "Congelador 1", quantity: 20 }],
    });
  });

  it("sin peso en la receta solo se cuenta por raciones", async () => {
    const inventory = await prisma.inventory.findFirstOrThrow({
      where: { tenantId, warehouseId: fridge, status: "PENDING" },
    });
    await expect(add(inventory.id, sinPeso, { kilos: 1 })).rejects.toThrow(
      "por raciones",
    );
    await add(inventory.id, sinPeso, { portions: 3 });
    expect(
      (await inventories.findOne(tenantId, inventory.id)).countedValue,
    ).toBe(6);
  });

  it("no toca inventarios ni recetas de otro restaurante", async () => {
    const id = (
      await prisma.inventory.findFirstOrThrow({
        where: { tenantId, status: "PENDING" },
      })
    ).id;
    await expect(
      recipes.addEntry("otro", userId, id, jarrete, { portions: 1 }),
    ).rejects.toThrow("Receta no encontrada");
    await expect(recipes.candidates("otro", id)).rejects.toThrow(
      "Inventario no encontrado",
    );
  });
});
