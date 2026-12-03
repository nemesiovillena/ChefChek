import { BadRequestException } from "@nestjs/common";
import {
  Decrypter,
  Encrypter,
  generateX25519Identity,
  identityToRecipient,
} from "age-encryption";

/**
 * Cifrado de las copias que salen a la cuenta del restaurante, en formato
 * estándar age (https://age-encryption.org). Se descifran sin ChefChek:
 *   age -d -i clave.txt copia.json.gz.age | gunzip > copia.json
 * La app solo guarda la clave pública: quien entre en el servidor no puede
 * leer esas copias.
 */

const RECIPIENT_PATTERN = /^age1[02-9ac-hj-np-z]{58}$/;
const IDENTITY_PATTERN = /^AGE-SECRET-KEY-1[02-9AC-HJ-NP-Z]{58}$/;

export interface BackupKeyPair {
  /** Clave de recuperación: solo se muestra una vez al restaurante. */
  identity: string;
  recipient: string;
}

export async function generateBackupKeyPair(): Promise<BackupKeyPair> {
  const identity = await generateX25519Identity();
  return { identity, recipient: await identityToRecipient(identity) };
}

export function isBackupRecipient(value: string): boolean {
  return RECIPIENT_PATTERN.test(value);
}

/** Acepta la clave tal como se descarga: con comentarios y saltos de línea. */
export function parseRecoveryKey(raw: string): string {
  const key = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("AGE-SECRET-KEY-"));
  if (!key || !IDENTITY_PATTERN.test(key)) {
    throw new BadRequestException(
      "La clave de recuperación no es válida. Debe empezar por AGE-SECRET-KEY-.",
    );
  }
  return key;
}

export async function encryptForRecipient(
  content: Buffer,
  recipient: string,
): Promise<Buffer> {
  if (!isBackupRecipient(recipient)) {
    throw new Error("Clave pública de copias no válida.");
  }
  const encrypter = new Encrypter();
  encrypter.addRecipient(recipient);
  return Buffer.from(await encrypter.encrypt(new Uint8Array(content)));
}

export async function decryptWithRecoveryKey(
  content: Buffer,
  identity: string,
): Promise<Buffer> {
  const decrypter = new Decrypter();
  decrypter.addIdentity(identity);
  try {
    return Buffer.from(await decrypter.decrypt(new Uint8Array(content)));
  } catch {
    throw new BadRequestException(
      "No se pudo descifrar la copia: la clave no corresponde a este archivo o el archivo está dañado.",
    );
  }
}

/** Texto del archivo que descarga el restaurante al crear la clave. */
export function recoveryKeyFileContent(
  pair: BackupKeyPair,
  tenantName: string,
  createdAt: Date,
): string {
  return [
    `# Clave de recuperación de las copias de ChefChek (${tenantName})`,
    `# Creada: ${createdAt.toISOString()}`,
    `# Clave pública: ${pair.recipient}`,
    "# Guárdala fuera de ChefChek. Sin ella, las copias de tu cuenta no se pueden leer.",
    "# Descifrar sin ChefChek: age -d -i este-archivo.txt copia.json.gz.age | gunzip > copia.json",
    pair.identity,
    "",
  ].join("\n");
}
