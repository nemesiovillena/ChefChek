import { WebCartaTranslateService } from "./web-carta-translate.service";

const TENANT = "tenant-1";
const DISH = "dish-1";

function build(
  dish: { description: string | null; translations: unknown } | null,
  aiContent = "",
) {
  const prisma: any = {
    webDish: {
      findFirst: jest.fn().mockResolvedValue(dish),
      update: jest.fn().mockResolvedValue({}),
    },
    webSite: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ defaultLocale: "es", locales: ["es", "en"] }),
    },
  };
  const completion: any = {
    complete: jest.fn().mockResolvedValue({
      content: JSON.stringify({ [DISH]: { en: { description: aiContent } } }),
    }),
  };
  const service = new WebCartaTranslateService(prisma, completion, {} as any);
  return { service, prisma, completion };
}

describe("WebCartaTranslateService.refreshDishDescription", () => {
  it("traduce la descripción y la añade sin tocar lo ya traducido a mano", async () => {
    const { service, prisma, completion } = build(
      {
        description: "Croqueta casera de jamón",
        translations: { en: { name: "Croquette" } },
      },
      "Homemade ham croquette",
    );
    await service.refreshDishDescription(TENANT, DISH);
    expect(completion.complete).toHaveBeenCalledTimes(1);
    expect(prisma.webDish.update).toHaveBeenCalledWith({
      where: { id: DISH },
      data: {
        translations: {
          en: { name: "Croquette", description: "Homemade ham croquette" },
        },
      },
    });
  });

  it("no llama a la IA si el plato no tiene descripción", async () => {
    const { service, prisma, completion } = build({
      description: "  ",
      translations: {},
    });
    await service.refreshDishDescription(TENANT, DISH);
    expect(completion.complete).not.toHaveBeenCalled();
    expect(prisma.webDish.update).not.toHaveBeenCalled();
  });

  it("no llama a la IA si la web tiene un solo idioma", async () => {
    const { service, prisma, completion } = build({
      description: "Croqueta",
      translations: {},
    });
    prisma.webSite.findUnique.mockResolvedValue({
      defaultLocale: "es",
      locales: ["es"],
    });
    await service.refreshDishDescription(TENANT, DISH);
    expect(completion.complete).not.toHaveBeenCalled();
    expect(prisma.webDish.update).not.toHaveBeenCalled();
  });
});
