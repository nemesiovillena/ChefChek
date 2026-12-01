import { createHash } from "node:crypto";
import { once } from "node:events";
import { promisify } from "node:util";
import { createGzip, gunzip } from "node:zlib";
import { serializeRow } from "./backup.serializer";
import { BackupPayload } from "./dto/backup.dto";

const gunzipAsync = promisify(gunzip);

/**
 * Tope del JSON descomprimido. V8 no admite cadenas de más de ~512 MB; cortar
 * antes da un error claro y evita que un .gz malicioso agote la memoria.
 */
export const MAX_BACKUP_JSON_BYTES = 450 * 1024 * 1024;

/** Filas serializadas por bloque: limita la cadena más grande en memoria. */
const ROWS_PER_CHUNK = 1000;

/**
 * Escribe una copia comprimida (.json.gz) tabla a tabla. El JSON resultante es
 * el mismo `{ data, meta }` de siempre, pero nunca existe entero en memoria.
 */
export class BackupArchiveWriter {
  private readonly gzip = createGzip();
  private readonly hash = createHash("sha256");
  private readonly chunks: Buffer[] = [];
  private readonly ended: Promise<void>;
  private firstTable = true;

  constructor() {
    this.gzip.on("data", (chunk: Buffer) => this.chunks.push(chunk));
    this.ended = new Promise((resolve, reject) => {
      this.gzip.once("end", resolve);
      this.gzip.once("error", reject);
    });
  }

  async writeTable(
    table: string,
    rows: Record<string, unknown>[],
  ): Promise<void> {
    const prefix = this.firstTable ? '{"data":{' : ",";
    this.firstTable = false;
    await this.write(`${prefix}${JSON.stringify(table)}:[`);
    for (let i = 0; i < rows.length; i += ROWS_PER_CHUNK) {
      const block = JSON.stringify(
        rows.slice(i, i + ROWS_PER_CHUNK).map((r) => serializeRow(r)),
      );
      await this.write(`${i > 0 ? "," : ""}${block.slice(1, -1)}`);
    }
    await this.write("]");
  }

  async finish(
    meta: BackupPayload["meta"],
  ): Promise<{ content: Buffer; checksum: string }> {
    const prefix = this.firstTable ? '{"data":{' : "";
    await this.write(`${prefix}},"meta":${JSON.stringify(meta)}}`);
    this.gzip.end();
    await this.ended;
    return {
      content: Buffer.concat(this.chunks),
      checksum: this.hash.digest("hex"),
    };
  }

  private async write(text: string): Promise<void> {
    this.hash.update(text, "utf8");
    if (!this.gzip.write(text, "utf8")) {
      await once(this.gzip, "drain");
    }
  }
}

/**
 * Devuelve los bytes del JSON de una copia. Detecta gzip por su cabecera, así
 * que las copias antiguas sin comprimir se siguen leyendo.
 */
export async function unpackBackup(content: Buffer): Promise<Buffer> {
  const isGzip = content[0] === 0x1f && content[1] === 0x8b;
  if (!isGzip) {
    if (content.length > MAX_BACKUP_JSON_BYTES) {
      throw new Error("La copia es demasiado grande para restaurarla aquí.");
    }
    return content;
  }
  return gunzipAsync(content, { maxOutputLength: MAX_BACKUP_JSON_BYTES });
}
