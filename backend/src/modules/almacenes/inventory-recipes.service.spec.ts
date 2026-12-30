import { InventoryRecipesService } from "./inventory-recipes.service";

/** Qué platos hechos salen en el recuento de un almacén. */
describe("InventoryRecipesService.linesOf", () => {
  const recipe = (id: string, name: string) => ({
    id,
    name,
    portions: 1,
    portionSize: 1,
    totalYieldWeight: null,
    totalCost: 12,
  });
  const RECIPES = [recipe("paletilla", "Paletilla"), recipe("rabo", "Rabo")];

  const makeService = (opts: { stored?: string[]; last?: string[] }) => {
    const prisma: any = {
      inventoryRecipeEntry: { findMany: jest.fn().mockResolvedValue([]) },
      inventory: {
        findFirst: jest.fn().mockResolvedValue({
          recipeEntries: (opts.last ?? []).map((recipeId) => ({ recipeId })),
        }),
      },
      recipe: {
        findMany: jest.fn(async ({ where }: any) =>
          RECIPES.filter((r) => where.id.in.includes(r.id)),
        ),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const portions: any = {
      recipesStoredIn: jest.fn().mockResolvedValue(opts.stored ?? []),
      availableByRecipe: jest
        .fn()
        .mockResolvedValue(new Map([["paletilla", 0]])),
    };
    return {
      service: new InventoryRecipesService(prisma, portions),
      portions,
    };
  };
  const inventory = { id: "i1", warehouseId: "w1", status: "PENDING" };

  it("enseña sin contar el que se guarda aquí, aunque su contador marque 0", async () => {
    const { service, portions } = makeService({ stored: ["paletilla"] });
    const lines = await service.linesOf("t1", inventory);
    expect(portions.recipesStoredIn).toHaveBeenCalledWith("t1", "w1");
    expect(lines).toEqual([
      expect.objectContaining({
        recipeId: "paletilla",
        counterPortions: 0,
        counted: null,
        value: null,
      }),
    ]);
  });

  it("no repite el que además se contó aquí la última vez", async () => {
    const { service } = makeService({
      stored: ["paletilla"],
      last: ["paletilla", "rabo"],
    });
    const lines = await service.linesOf("t1", inventory);
    expect(lines.map((l) => [l.recipeId, l.counterPortions])).toEqual([
      ["paletilla", 0],
      ["rabo", null],
    ]);
  });

  it("no añade platos a un inventario cerrado", async () => {
    const { service } = makeService({ stored: ["paletilla"] });
    expect(
      await service.linesOf("t1", { ...inventory, status: "COMPLETED" }),
    ).toEqual([]);
  });
});
