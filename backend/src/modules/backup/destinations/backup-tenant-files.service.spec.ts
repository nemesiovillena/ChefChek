import { gzipSync } from "node:zlib";
import { BackupTenantFilesService } from "./backup-tenant-files.service";
import {
  FilesArchive,
  findFileReferences,
  isFilesArchive,
  packFilesArchive,
  sha256Hex,
} from "./backup-tenant-files.util";

const CDN = "https://chefchek.b-cdn.net";
const T1 = "cmt1aaaaaaaaaaaaaaaaaaaaa";
const T2 = "cmt2bbbbbbbbbbbbbbbbbbbbb";

describe("Imágenes y adjuntos de la copia del restaurante", () => {
  it("encuentra sus imágenes del CDN y sus adjuntos, también dentro de JSON", () => {
    const json = JSON.stringify({
      data: {
        recipes: [{ imageUrl: `${CDN}/uploads/recipes/a.jpg` }],
        users: [{ avatarUrl: "/uploads/users/b.png" }],
        products: [{ imageUrl: "https://images.pexels.com/photos/1/x.jpg" }],
        sicted_training_attendances: [
          { certificate: { storageKey: `sicted-training/${T1}/c.pdf` } },
        ],
        // JSON guardado como texto dentro de otra cadena.
        purchase_order_events: [
          {
            payload: JSON.stringify({
              photoUrl: `${CDN}/uploads/pedidos-compra/d.jpg`,
            }),
          },
        ],
      },
    });

    expect(findFileReferences(json, T1, CDN)).toEqual([
      { kind: "private", key: `sicted-training/${T1}/c.pdf` },
      { kind: "public", key: "uploads/pedidos-compra/d.jpg" },
      { kind: "public", key: "uploads/recipes/a.jpg" },
      { kind: "public", key: "uploads/users/b.png" },
    ]);
  });

  it("no copia adjuntos de otro restaurante, copias, URL ajenas ni rutas trucadas", () => {
    const json = JSON.stringify({
      a: `employee-documents/${T2}/x.pdf`,
      b: `backups/${T1}/copia.json.gz`,
      c: "https://evil.example.com/uploads/recipes/a.jpg",
      d: `${CDN}/uploads/recipes/../../backups/x.json`,
      e: `texto con ${CDN}/uploads/recipes/a.jpg dentro`,
    });

    expect(findFileReferences(json, T1, CDN)).toEqual([]);
  });

  it("reconoce el paquete de archivos sin confundirlo con una copia de datos", async () => {
    const archive = await packFilesArchive(archiveWith([]));
    expect(await isFilesArchive(archive)).toBe(true);
    expect(
      await isFilesArchive(gzipSync(Buffer.from('{"data":{},"meta":{}}'))),
    ).toBe(false);
    expect(await isFilesArchive(Buffer.from("no es gzip"))).toBe(false);
  });

  describe("recuperar", () => {
    let bunny: {
      imagesEnabled: boolean;
      backupsEnabled: boolean;
      readImage: jest.Mock;
      readPrivateFile: jest.Mock;
      uploadImage: jest.Mock;
      uploadPrivateFile: jest.Mock;
    };
    let service: BackupTenantFilesService;

    beforeEach(() => {
      bunny = {
        imagesEnabled: true,
        backupsEnabled: true,
        readImage: jest.fn().mockResolvedValue(null),
        readPrivateFile: jest.fn().mockResolvedValue(null),
        uploadImage: jest.fn(),
        uploadPrivateFile: jest.fn(),
      };
      service = new BackupTenantFilesService(bunny as never);
    });

    it("devuelve los que faltan y nunca sobrescribe uno que ya existe", async () => {
      bunny.readImage.mockImplementation((key: string) =>
        Promise.resolve(key.endsWith("b.jpg") ? Buffer.from("otro") : null),
      );
      const archive = await packFilesArchive(
        archiveWith([
          file("public", "uploads/recipes/a.jpg", "foto a"),
          file("public", "uploads/recipes/b.jpg", "foto b"),
          file("private", `sicted-training/${T1}/c.pdf`, "certificado"),
        ]),
      );

      const summary = await service.restore(T1, archive);

      expect(summary).toEqual({ restored: 2, alreadyPresent: 1, skipped: 0 });
      expect(bunny.uploadImage).toHaveBeenCalledTimes(1);
      expect(bunny.uploadImage).toHaveBeenCalledWith(
        "uploads/recipes/a.jpg",
        Buffer.from("foto a"),
        "image/jpeg",
      );
      expect(bunny.uploadPrivateFile).toHaveBeenCalledWith(
        `sicted-training/${T1}/c.pdf`,
        Buffer.from("certificado"),
        "application/pdf",
      );
    });

    it("descarta adjuntos de otro restaurante, rutas trucadas y contenido alterado", async () => {
      const altered = file("public", "uploads/recipes/a.jpg", "foto a");
      altered.data = Buffer.from("cambiada").toString("base64");
      const archive = await packFilesArchive(
        archiveWith([
          file("private", `sicted-training/${T2}/c.pdf`, "ajeno"),
          file("public", "uploads/../backups/x.json", "truco"),
          altered,
        ]),
      );

      const summary = await service.restore(T1, archive);

      expect(summary).toEqual({ restored: 0, alreadyPresent: 0, skipped: 3 });
      expect(bunny.uploadImage).not.toHaveBeenCalled();
      expect(bunny.uploadPrivateFile).not.toHaveBeenCalled();
    });

    it("rechaza un archivo que no es un paquete de imágenes", async () => {
      await expect(
        service.restore(T1, gzipSync(Buffer.from('{"data":{}}'))),
      ).rejects.toThrow("no es una copia de imágenes");
    });
  });

  describe("preparar", () => {
    it("lee solo los archivos referenciados y cuenta los que faltan", async () => {
      const bunny = {
        imagesEnabled: true,
        backupsEnabled: true,
        readImage: jest
          .fn()
          .mockImplementation((key: string) =>
            Promise.resolve(
              key === "uploads/recipes/a.jpg" ? Buffer.from("foto") : null,
            ),
          ),
        readPrivateFile: jest.fn(),
      };
      const saved = process.env.BUNNY_CDN_URL;
      process.env.BUNNY_CDN_URL = CDN;
      const exported = gzipSync(
        JSON.stringify({
          data: {
            recipes: [
              { imageUrl: `${CDN}/uploads/recipes/a.jpg` },
              { imageUrl: `${CDN}/uploads/recipes/perdida.jpg` },
            ],
          },
        }),
      );

      const result = await new BackupTenantFilesService(bunny as never).collect(
        T1,
        exported,
      );
      process.env.BUNNY_CDN_URL = saved;

      expect(result?.archive.files.map((f) => f.key)).toEqual([
        "uploads/recipes/a.jpg",
      ]);
      expect(result?.archive.missing).toEqual([
        { kind: "public", key: "uploads/recipes/perdida.jpg" },
      ]);
      expect(result?.warning).toContain("Faltan 1");
      expect(bunny.readPrivateFile).not.toHaveBeenCalled();
    });

    it("sin archivos propios no prepara nada", async () => {
      const service = new BackupTenantFilesService({} as never);
      expect(
        await service.collect(T1, gzipSync('{"data":{"recipes":[]}}')),
      ).toBeNull();
    });
  });
});

function file(kind: "public" | "private", key: string, content: string) {
  const data = Buffer.from(content);
  return {
    kind,
    key,
    sha256: sha256Hex(data),
    size: data.length,
    data: data.toString("base64"),
  };
}

function archiveWith(files: FilesArchive["files"]): FilesArchive {
  return {
    format: "chefchek-archivos",
    version: 1,
    tenantId: T1,
    createdAt: "2026-12-03T00:00:00.000Z",
    files,
    missing: [],
  };
}
