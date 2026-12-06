import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { WebSiteService } from "./web-site.service";

const TENANT = "t1";
const baseRow = {
  id: "w1",
  tenantId: TENANT,
  customDomain: "chefchek.warynessy.com",
  templateKey: "elegante",
  status: "PUBLISHED",
  sections: { carta: true, galeria: false },
  defaultLocale: "es",
  locales: ["en"],
  createdAt: new Date(),
  updatedAt: new Date(),
};
const tenant = {
  slug: "warynessy",
  name: "Warynessy",
  isActive: true,
  deletedAt: null,
};

describe("WebSiteService", () => {
  let service: WebSiteService;
  const prisma: any = {
    webSite: { upsert: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
    tenant: { findUnique: jest.fn() },
  };
  const revalidation = { revalidateHosts: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.WEB_PREVIEW_SECRET = "secreto-de-prueba";
    service = new WebSiteService(prisma, revalidation as any);
    prisma.webSite.upsert.mockResolvedValue(baseRow);
    prisma.webSite.update.mockImplementation(({ data }: any) => ({
      ...baseRow,
      ...data,
    }));
  });

  describe("resolveHost", () => {
    it("encuentra la web por su dominio, sin importar mayúsculas ni puerto", async () => {
      prisma.webSite.findUnique.mockResolvedValue({ ...baseRow, tenant });
      const site = await service.resolveHost("ChefChek.Warynessy.com:443");
      expect(prisma.webSite.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { customDomain: "chefchek.warynessy.com" },
        }),
      );
      expect(site).toMatchObject({
        tenantSlug: "warynessy",
        published: true,
        locales: ["es", "en"],
        sections: expect.objectContaining({
          carta: true,
          galeria: false,
          menus: true,
        }),
      });
    });

    it("no devuelve ids internos", async () => {
      prisma.webSite.findUnique.mockResolvedValue({ ...baseRow, tenant });
      const site = await service.resolveHost("chefchek.warynessy.com");
      expect(JSON.stringify(site)).not.toMatch(/"id"|tenantId|w1|t1/);
    });

    it("guarda el resultado en caché", async () => {
      prisma.webSite.findUnique.mockResolvedValue({ ...baseRow, tenant });
      await service.resolveHost("chefchek.warynessy.com");
      await service.resolveHost("chefchek.warynessy.com");
      expect(prisma.webSite.findUnique).toHaveBeenCalledTimes(1);
    });

    it("ignora restaurantes dados de baja", async () => {
      prisma.webSite.findUnique.mockResolvedValue({
        ...baseRow,
        tenant: { ...tenant, isActive: false },
      });
      expect(await service.resolveHost("chefchek.warynessy.com")).toBeNull();
    });
  });

  describe("requireVisible", () => {
    it("host desconocido → 404", async () => {
      prisma.webSite.findUnique.mockResolvedValue(null);
      await expect(service.requireVisible("otro.com")).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("borrador sin vista previa → 404; con token válido → se ve", async () => {
      prisma.webSite.findUnique
        .mockResolvedValueOnce({ ...baseRow, status: "DRAFT", tenant })
        .mockResolvedValueOnce(baseRow);
      await expect(
        service.requireVisible("chefchek.warynessy.com"),
      ).rejects.toBeInstanceOf(NotFoundException);
      const { token } = await service.createPreviewToken(TENANT);
      await expect(
        service.requireVisible("chefchek.warynessy.com", token),
      ).resolves.toMatchObject({
        published: false,
      });
    });

    it("un token de otra web o caducado no vale", async () => {
      prisma.webSite.findUnique.mockResolvedValueOnce(baseRow);
      const { token } = await service.createPreviewToken(TENANT);
      expect(service.verifyPreviewToken("otro.com", token)).toBe(false);
      const [, sig] = token.split(".");
      expect(
        service.verifyPreviewToken(
          "chefchek.warynessy.com",
          `${Date.now() - 1}.${sig}`,
        ),
      ).toBe(false);
      expect(
        service.verifyPreviewToken("chefchek.warynessy.com", "basura"),
      ).toBe(false);
    });
  });

  describe("update", () => {
    it("normaliza el dominio y revalida el dominio viejo y el nuevo", async () => {
      const view = await service.update(TENANT, {
        customDomain: "https://Carta.Ejemplo.com/es",
      });
      expect(prisma.webSite.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { customDomain: "carta.ejemplo.com" },
        }),
      );
      expect(view.customDomain).toBe("carta.ejemplo.com");
      expect(revalidation.revalidateHosts).toHaveBeenCalledWith([
        "chefchek.warynessy.com",
        "carta.ejemplo.com",
      ]);
    });

    it("rechaza dominios inválidos o de ChefChek", async () => {
      await expect(
        service.update(TENANT, { customDomain: "no es un dominio" }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.update(TENANT, { customDomain: "app.chefchek.com" }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("dominio repetido → conflicto", async () => {
      prisma.webSite.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError("dup", {
          code: "P2002",
          clientVersion: "5",
        }),
      );
      await expect(
        service.update(TENANT, { customDomain: "otra.com" }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it("rechaza secciones desconocidas y plantillas no disponibles", async () => {
      await expect(
        service.update(TENANT, { sections: { tienda: true } }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.update(TENANT, { templateKey: "informal" }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("publicar y cambiar secciones conserva las demás", async () => {
      await service.update(TENANT, {
        published: false,
        sections: { carta: false },
      });
      const { data } = prisma.webSite.update.mock.calls[0][0];
      expect(data.status).toBe("DRAFT");
      expect(data.sections).toMatchObject({
        carta: false,
        galeria: false,
        menus: true,
      });
    });
  });
});
