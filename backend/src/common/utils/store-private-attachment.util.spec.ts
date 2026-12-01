import { BunnyStorageService } from "../bunny/bunny-storage.service";
import { readPrivateAttachment } from "./store-private-attachment.util";

describe("readPrivateAttachment", () => {
  const downloadBackup = jest.fn().mockResolvedValue(Buffer.from("ok"));
  const bunny = {
    backupsEnabled: true,
    downloadBackup,
  } as unknown as BunnyStorageService;

  beforeEach(() => downloadBackup.mockClear());

  it("lee un adjunto del propio restaurante", async () => {
    const key = "sicted-maintenance/t1/a.pdf";
    expect(await readPrivateAttachment(bunny, "t1", key)).toEqual(
      Buffer.from("ok"),
    );
    expect(downloadBackup).toHaveBeenCalledWith(key);
  });

  it.each([
    "sicted-maintenance/t2/a.pdf",
    "backups/t1/copia.json.gz",
    "server-pg-dumps/t1/copia.dump",
    "server-pg-dumps/copia.dump",
    "sicted-maintenance/t1/../../backups/t2/a.json",
    "sicted-maintenance\\t1\\..",
    "/sicted-maintenance/t1",
    "./t1/a.pdf",
  ])("no lee %s", async (key) => {
    await expect(readPrivateAttachment(bunny, "t1", key)).rejects.toThrow(
      "Adjunto no encontrado",
    );
    expect(downloadBackup).not.toHaveBeenCalled();
  });
});
