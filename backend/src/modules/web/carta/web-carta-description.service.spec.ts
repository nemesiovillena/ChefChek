import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { AssistantCompletionError } from "../../ai-assistant/assistant-completion.service";
import { WebCartaDescriptionService } from "./web-carta-description.service";

const TENANT = "tenant-1";

function build(opts: {
  dish?: {
    name: string;
    recipeId: string | null;
    category: { name: string };
  } | null;
  ingredients?: string[];
  /** Precios del plato enlazados al TPV (para la receta vía plato de Cuiner). */
  prices?: {
    posProduct: { source: string; type: string; code: string } | null;
  }[];
  /** Mapa de platos de Cuiner: devuelve la receta enlazada. */
  cuinerMaps?: { recipeId: string | null }[];
  completion?: () => Promise<{ content: string }>;
}) {
  const prisma: any = {
    webDish: {
      findFirst: jest.fn().mockResolvedValue(
        opts.dish === undefined
          ? {
              name: "Croqueta",
              recipeId: "r1",
              category: { name: "Aperitivos" },
            }
          : opts.dish,
      ),
    },
    webDishPrice: {
      findMany: jest.fn().mockResolvedValue(opts.prices ?? []),
    },
    posProduct: {
      findMany: jest
        .fn()
        .mockResolvedValue(
          (opts.prices ?? []).map((p) => p.posProduct).filter(Boolean),
        ),
    },
    cuinerDishMap: {
      findMany: jest.fn().mockResolvedValue(opts.cuinerMaps ?? []),
    },
    recipe: {
      findFirst: jest.fn().mockResolvedValue({
        ingredients: (opts.ingredients ?? ["Jamón", "Jamón", "Bechamel"]).map(
          (name) => ({
            product: { name },
          }),
        ),
      }),
    },
  };
  const completion: any = {
    complete: jest.fn(
      opts.completion ??
        (async () => ({ content: "Croqueta cremosa de jamón." })),
    ),
  };
  return {
    service: new WebCartaDescriptionService(prisma, completion),
    prisma,
    completion,
  };
}

describe("WebCartaDescriptionService.suggest", () => {
  it("propone una descripción a partir de los ingredientes únicos de la ficha", async () => {
    const { service, prisma, completion } = build({});
    const r = await service.suggest(TENANT, "d1", "cercano");
    expect(r).toEqual({
      description: "Croqueta cremosa de jamón.",
      rejected: null,
    });
    expect(prisma.webDish.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "d1", tenantId: TENANT } }),
    );
    const messages = completion.complete.mock.calls[0][1];
    expect(messages[1].content).toContain("Ingredientes: Jamón, Bechamel");
  });

  it("no guarda nada: solo lee y consulta a la IA", async () => {
    const { service, prisma } = build({});
    await service.suggest(TENANT, "d1", "cercano");
    expect(Object.keys(prisma.webDish)).toEqual(["findFirst"]);
  });

  it("404 si el plato no existe en el tenant", async () => {
    const { service } = build({ dish: null });
    await expect(
      service.suggest(TENANT, "x", "cercano"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("400 si el plato no tiene ficha técnica, sin llamar a la IA", async () => {
    const { service, completion } = build({
      dish: { name: "Agua", recipeId: null, category: { name: "Bebidas" } },
    });
    await expect(
      service.suggest(TENANT, "d1", "cercano"),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(completion.complete).not.toHaveBeenCalled();
  });

  it("usa la receta del plato de Cuiner enlazado si el plato no tiene receta propia", async () => {
    const { service, prisma, completion } = build({
      dish: {
        name: "Sepia tartara",
        recipeId: null,
        category: { name: "Entrantes" },
      },
      prices: [{ posProduct: { source: "CUINER", type: "P", code: "00647" } }],
      cuinerMaps: [{ recipeId: "r-sepia" }],
    });
    const r = await service.suggest(TENANT, "d1", "cercano");
    expect(r.description).toBe("Croqueta cremosa de jamón.");
    expect(prisma.cuinerDishMap.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: TENANT }),
      }),
    );
    expect(prisma.recipe.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "r-sepia", tenantId: TENANT } }),
    );
    expect(completion.complete).toHaveBeenCalledTimes(1);
  });

  it("400 si el plato enlazado a Cuiner no tiene receta en el mapa", async () => {
    const { service, completion } = build({
      dish: { name: "Foie", recipeId: null, category: { name: "Entrantes" } },
      prices: [{ posProduct: { source: "CUINER", type: "P", code: "00653" } }],
      cuinerMaps: [{ recipeId: null }],
    });
    await expect(
      service.suggest(TENANT, "d1", "cercano"),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(completion.complete).not.toHaveBeenCalled();
  });

  it("400 si la ficha no tiene ingredientes", async () => {
    const { service, completion } = build({ ingredients: [] });
    await expect(
      service.suggest(TENANT, "d1", "cercano"),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(completion.complete).not.toHaveBeenCalled();
  });

  it("rechaza la propuesta si nombra un alérgeno que no está en la ficha", async () => {
    const { service } = build({
      completion: async () => ({ content: "Con queso fundido." }),
    });
    const r = await service.suggest(TENANT, "d1", "cercano");
    expect(r.description).toBeNull();
    expect(r.rejected).toContain("queso");
  });

  it("traduce un fallo de la IA a 503 con su mensaje", async () => {
    const { service } = build({
      completion: async () => {
        throw new AssistantCompletionError("Configura el proveedor de IA.");
      },
    });
    await expect(
      service.suggest(TENANT, "d1", "cercano"),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
