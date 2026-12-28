import { Test, TestingModule } from "@nestjs/testing";
import { AppModule } from "../../src/app.module";
import { PrismaService } from "../../src/common/services/prisma.service";
import { InventoryService } from "../../src/modules/almacenes/inventory.service";
import { CuinerStockService } from "../../src/modules/cuiner/cuiner-stock.service";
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

  it("las ventas gastan primero lo contado hecho y luego ingredientes", async () => {
    const sales = moduleRef.get(CuinerStockService, { strict: false });
    await prisma.cuinerConfig.create({
      data: { tenantId, centro: "02" } as any,
    });
    const supplier = await prisma.supplier.create({
      data: { tenantId, name: "Carnes" } as any,
    });
    const meat = await prisma.product.create({
      data: {
        tenantId,
        supplierId: supplier.id,
        name: "Cordero",
        purchaseFormat: "Kilo",
        purchasePrice: 10,
        referenceUnit: "kilo",
        unitSize: 1,
        netPrice: 10,
      } as any,
    });
    const dish = await prisma.recipe.create({
      data: {
        tenantId,
        name: "Cordero asado",
        portions: 1,
        portionSize: 500,
        totalCost: 5,
        ingredients: {
          create: { productId: meat.id, quantity: 0.5, unit: "kg" },
        } as any,
      },
    });
    await prisma.cuinerDishMap.create({
      data: { tenantId, tipo: "P", producto: "1", recipeId: dish.id } as any,
    });
    const open = await prisma.inventory.findFirstOrThrow({
      where: { tenantId, warehouseId: fridge, status: "PENDING" },
    });
    await add(open.id, dish.id, { portions: 3 });
    await prisma.inventoryItem.create({
      data: {
        inventoryId: open.id,
        productId: meat.id,
        quantity: 10,
        actualQuantity: 10,
        unit: "kilo",
        countedAt: new Date(),
      } as any,
    });
    await inventories.complete(tenantId, open.id);

    const sell = (ticket: number, unidades: number) =>
      prisma.cuinerSaleLine.create({
        data: {
          tenantId,
          idVentasCab: ticket,
          linea: 1,
          fecha: new Date(Date.now() + 86_400_000),
          tipo: "P",
          producto: "1",
          unidades,
        },
      });
    const stock = async () =>
      (
        await prisma.stock.findFirstOrThrow({
          where: { tenantId, productId: meat.id, warehouseId: fridge },
        })
      ).quantity;

    await sell(1, 2);
    expect(await sales.apply(tenantId)).toMatchObject({
      applied: 1,
      movements: 0,
    });
    expect(await stock()).toBe(10);
    // Quedaba 1 hecha: de las 3 siguientes, 2 gastan medio kilo cada una.
    await sell(2, 3);
    const preview = await sales.preview(tenantId);
    expect(preview.madeDishes).toEqual([
      { recipeId: dish.id, name: "Cordero asado", portions: 1 },
    ]);
    await sales.apply(tenantId);
    expect(await stock()).toBe(9);
  });

  it("un inventario abierto con solo elaborados detiene las ventas", async () => {
    const sales = moduleRef.get(CuinerStockService, { strict: false });
    const open = await prisma.inventory.findFirstOrThrow({
      where: { tenantId, warehouseId: freezer, status: "PENDING" },
    });
    await add(open.id, jarrete, { portions: 1 });
    await expect(sales.apply(tenantId)).rejects.toThrow("mientras se cuenta");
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
