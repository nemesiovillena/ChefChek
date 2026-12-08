import { Test, TestingModule } from "@nestjs/testing";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { EtiquetadoController } from "./etiquetado.controller";
import { FoodLabelService } from "./services/food-label.service";
import { FoodLabelContextService } from "./services/food-label-context.service";
import { FoodLabelPdfService } from "./services/food-label-pdf.service";
import { LabelPrintLogService } from "./services/label-print-log.service";
import { FoodLabelZplService } from "./services/food-label-zpl.service";
import { EtiquetadoConfigService } from "./services/etiquetado-config.service";
import { AuthGuard } from "../../guards/auth.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import { RolesGuard } from "../../guards/roles.guard";
import { ModuleGuard } from "../../guards/module.guard";
import { ROLES_KEY } from "../../guards/roles.guard";
import {
  SectionAccessGuard,
  SECTION_METADATA_KEY,
} from "../../guards/section-access.guard";

describe("EtiquetadoController", () => {
  let controller: EtiquetadoController;

  const foodLabels = {
    create: jest.fn(),
    list: jest.fn(),
    getById: jest.fn(),
    void: jest.fn(),
  };
  const context = {
    forRecipe: jest.fn(),
    forProduct: jest.fn(),
    searchProducts: jest.fn(),
  };

  const req = { tenantId: "t1", user: { id: "u1", name: "Ana" } };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EtiquetadoController],
      providers: [
        { provide: FoodLabelService, useValue: foodLabels },
        { provide: FoodLabelContextService, useValue: context },
        { provide: FoodLabelPdfService, useValue: { generate: jest.fn() } },
        { provide: FoodLabelZplService, useValue: { generate: jest.fn() } },
        {
          provide: EtiquetadoConfigService,
          useValue: {
            getConfig: jest.fn(),
            setThermalProfiles: jest.fn(),
            setDefaultFormat: jest.fn(),
            setExpiryWarningDays: jest.fn(),
            resolveSpec: jest.fn(),
            resolveThermalProfile: jest.fn(),
          },
        },
        {
          provide: LabelPrintLogService,
          useValue: { create: jest.fn(), list: jest.fn() },
        },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(TenantGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(ModuleGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(SectionAccessGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(EtiquetadoController);
  });

  it("forwards create with tenant + session user", async () => {
    foodLabels.create.mockResolvedValue({ id: "fl1" });
    await controller.create(req, { labelType: "ELABORATED", recipeId: "r1" });
    expect(foodLabels.create).toHaveBeenCalledWith("t1", req.user, {
      labelType: "ELABORATED",
      recipeId: "r1",
    });
  });

  it("routes prep-context by recipeId / productId", async () => {
    await controller.prepContext(req, "r1", undefined);
    expect(context.forRecipe).toHaveBeenCalledWith("t1", "r1");
    await controller.prepContext(req, undefined, "p1");
    expect(context.forProduct).toHaveBeenCalledWith("t1", "p1");
  });

  it("searches products for the handled-article picker within the tenant", async () => {
    context.searchProducts.mockResolvedValue([{ id: "p1", name: "Tomate" }]);
    await expect(controller.productOptions(req, "tom")).resolves.toEqual([
      { id: "p1", name: "Tomate" },
    ]);
    expect(context.searchProducts).toHaveBeenCalledWith("t1", "tom");
  });

  // El buscador de la etiqueta no puede depender de la sección Artículos: un
  // rol con Artículos oculto debe seguir pudiendo emitir etiquetas.
  it("gates the product picker by label emission, not by the Artículos section", () => {
    const handler = EtiquetadoController.prototype.productOptions;
    expect(Reflect.getMetadata(SECTION_METADATA_KEY, handler)).toEqual([
      "etiquetado.emit",
    ]);
    expect(
      Reflect.getMetadata(SECTION_METADATA_KEY, EtiquetadoController),
    ).toEqual(["etiquetado"]);
  });

  it("rejects prep-context with neither id", async () => {
    await expect(
      controller.prepContext(req, undefined, undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  // Cocina cambia de rollo con su cuenta (rol Usuario): tiene que poder
  // guardar medidas y formato, pero no el aviso de caducidad de APPCC.
  it("lets any label user save rolls and format, not the expiry warning", async () => {
    expect(
      Reflect.getMetadata(
        ROLES_KEY,
        EtiquetadoController.prototype.updateConfig,
      ),
    ).toEqual(["USER"]);

    const config = (controller as any).config;
    config.setThermalProfiles.mockResolvedValue([{ id: "b" }]);
    config.getConfig.mockResolvedValue({ defaultFormat: "thermal:b" });
    const cocina = { ...req, user: { id: "u1", role: "USER" } };
    const rolls = [{ id: "b", name: "B", widthMm: 57, heightMm: 32 }];

    await controller.updateConfig(cocina, {
      thermalProfiles: rolls,
      defaultFormat: "thermal:b",
    });
    expect(config.setThermalProfiles).toHaveBeenCalledWith("t1", rolls, "u1");
    expect(config.setDefaultFormat).toHaveBeenCalledWith(
      "t1",
      "u1",
      "thermal:b",
      [{ id: "b" }],
    );

    await expect(
      controller.updateConfig(cocina, { expiryWarningDays: 5 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(config.setExpiryWarningDays).not.toHaveBeenCalled();
  });
});
