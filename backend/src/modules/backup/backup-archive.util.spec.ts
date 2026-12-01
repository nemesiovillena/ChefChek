import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { BackupArchiveWriter, unpackBackup } from "./backup-archive.util";
import { deserializeRow } from "./backup.serializer";
import { BackupPayload } from "./dto/backup.dto";

const meta: BackupPayload["meta"] = {
  schemaVersion: 1,
  app: "chefchek",
  exportedAt: "2026-12-01T00:00:00.000Z",
  scope: "TENANT",
  tenantId: "t1",
  counts: {},
};

describe("archivo de copia comprimido", () => {
  it("conserva todas las filas y tipos, también entre bloques", async () => {
    const rows = Array.from({ length: 2501 }, (_, i) => ({
      id: `ñ-${i}`,
      big: BigInt(i),
      at: new Date(i),
      qty: 100.85000000000001,
    }));
    const writer = new BackupArchiveWriter();
    await writer.writeTable("vacia", []);
    await writer.writeTable("filas", rows);
    const { content, checksum } = await writer.finish(meta);

    const json = await unpackBackup(content);
    const payload = JSON.parse(json.toString("utf8")) as BackupPayload;
    expect(payload.meta).toEqual(meta);
    expect(payload.data.vacia).toEqual([]);
    expect(payload.data.filas.map(deserializeRow)).toEqual(rows);
    expect(createHash("sha256").update(json).digest("hex")).toBe(checksum);
  });

  it("genera un JSON válido sin tablas", async () => {
    const { content } = await new BackupArchiveWriter().finish(meta);
    expect(JSON.parse(gunzipSync(content).toString())).toEqual({
      data: {},
      meta,
    });
  });

  it("sigue leyendo copias antiguas sin comprimir", async () => {
    const old = Buffer.from('{"meta":{},"data":{}}');
    expect(await unpackBackup(old)).toEqual(old);
  });

  it("rechaza un archivo comprimido cortado", async () => {
    const { content } = await new BackupArchiveWriter().finish(meta);
    await expect(unpackBackup(content.subarray(0, -10))).rejects.toThrow();
  });
});
