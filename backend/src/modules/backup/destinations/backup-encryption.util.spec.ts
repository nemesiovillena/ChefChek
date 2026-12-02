import {
  decryptWithRecoveryKey,
  encryptForRecipient,
  generateBackupKeyPair,
  isBackupRecipient,
  parseRecoveryKey,
  recoveryKeyFileContent,
} from "./backup-encryption.util";

describe("Cifrado de las copias del restaurante", () => {
  it("descifra con la clave de recuperación lo cifrado con la pública", async () => {
    const pair = await generateBackupKeyPair();
    const content = Buffer.from("copia de prueba");
    const encrypted = await encryptForRecipient(content, pair.recipient);

    expect(encrypted.toString("utf8", 0, 21)).toBe("age-encryption.org/v1");
    expect(encrypted.includes(content)).toBe(false);
    expect(await decryptWithRecoveryKey(encrypted, pair.identity)).toEqual(
      content,
    );
  });

  it("no descifra con la clave de otro restaurante", async () => {
    const mine = await generateBackupKeyPair();
    const other = await generateBackupKeyPair();
    const encrypted = await encryptForRecipient(
      Buffer.from("x"),
      mine.recipient,
    );

    await expect(
      decryptWithRecoveryKey(encrypted, other.identity),
    ).rejects.toThrow("la clave no corresponde");
  });

  it("lee la clave del archivo descargado, con sus comentarios", async () => {
    const pair = await generateBackupKeyPair();
    const file = recoveryKeyFileContent(pair, "Restaurante", new Date());

    expect(parseRecoveryKey(file)).toBe(pair.identity);
    expect(parseRecoveryKey(`  ${pair.identity}  \r\n`)).toBe(pair.identity);
  });

  it("rechaza claves mal formadas", async () => {
    const pair = await generateBackupKeyPair();

    expect(() => parseRecoveryKey("AGE-SECRET-KEY-1abc")).toThrow();
    expect(() => parseRecoveryKey("")).toThrow();
    expect(isBackupRecipient(pair.recipient)).toBe(true);
    expect(isBackupRecipient(`${pair.recipient}x`)).toBe(false);
    await expect(
      encryptForRecipient(Buffer.from("x"), "age1nope"),
    ).rejects.toThrow();
  });
});
