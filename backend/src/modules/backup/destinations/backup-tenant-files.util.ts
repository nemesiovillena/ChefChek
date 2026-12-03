import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { createGunzip, gunzip, gzip } from "node:zlib";
import { isOwnAttachment } from "../../../common/utils/store-private-attachment.util";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

export const FILES_ARCHIVE_FORMAT = "chefchek-archivos";
/** Por encima de esto no se copian: hace falta otra forma de copiarlos. */
export const MAX_TENANT_FILES_BYTES = 200 * 1024 * 1024;
/** Base64 de lo anterior y algo de margen para el JSON. */
const MAX_ARCHIVE_JSON_BYTES = 300 * 1024 * 1024;

export type StoredFileKind = "public" | "private";

export interface StoredFileRef {
  kind: StoredFileKind;
  /** `uploads/<categoría>/<archivo>` o `<categoría>/<tenantId>/<archivo>`. */
  key: string;
}

export interface ArchivedFile extends StoredFileRef {
  sha256: string;
  size: number;
  /** Contenido en base64. */
  data: string;
}

export interface FilesArchive {
  format: typeof FILES_ARCHIVE_FORMAT;
  version: 1;
  tenantId: string;
  createdAt: string;
  files: ArchivedFile[];
  /** Referenciados en los datos pero ausentes del almacenamiento. */
  missing: StoredFileRef[];
}

const FILE_NAME = "[A-Za-z0-9][A-Za-z0-9._-]*";
const PUBLIC_KEY = new RegExp(`^uploads/[a-z0-9-]+/${FILE_NAME}$`);

export function isPublicFileKey(key: string): boolean {
  return PUBLIC_KEY.test(key);
}

/**
 * Archivos a los que apuntan los datos de una copia. Como la copia solo lleva
 * las filas de ese restaurante, nunca aparece un archivo de otro, y cualquier
 * campo nuevo (también dentro de JSON) queda cubierto sin declararlo.
 *
 * Solo cuentan valores completos: la URL del CDN de ChefChek (o la ruta local
 * `/uploads/…`) y las claves privadas con el id de este restaurante. Las URL
 * externas (Pexels, webs de recetas) no se copian.
 */
export function findFileReferences(
  json: string,
  tenantId: string,
  cdnUrl: string,
): StoredFileRef[] {
  const found = new Map<string, StoredFileRef>();
  const prefix = cdnUrl
    ? `(?:${escapeRegExp(cdnUrl.replace(/\/+$/, ""))})?`
    : "";
  // Entre comillas, también si el JSON va escapado dentro de otra cadena.
  const publicRe = new RegExp(
    `(?<=")${prefix}/(uploads/[a-z0-9-]+/${FILE_NAME})(?=\\\\?")`,
    "g",
  );
  for (const [, key] of json.matchAll(publicRe)) {
    found.set(`public:${key}`, { kind: "public", key });
  }
  const privateRe = new RegExp(
    `(?<=")([a-z0-9_-]+/${escapeRegExp(tenantId)}/${FILE_NAME})(?=\\\\?")`,
    "g",
  );
  for (const [, key] of json.matchAll(privateRe)) {
    if (isOwnAttachment(key, tenantId)) {
      found.set(`private:${key}`, { kind: "private", key });
    }
  }
  return [...found.values()].sort(compareRefs);
}

/** Cambia si cambia cualquier archivo o la lista de los que faltan. */
export function filesFingerprint(
  files: Array<StoredFileRef & { sha256: string }>,
  missing: StoredFileRef[],
): string {
  const lines = [
    ...files.map((f) => `${f.kind}:${f.key}:${f.sha256}`),
    ...missing.map((m) => `${m.kind}:${m.key}:falta`),
  ].sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

export function sha256Hex(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export async function packFilesArchive(archive: FilesArchive): Promise<Buffer> {
  return gzipAsync(Buffer.from(JSON.stringify(archive)));
}

const ARCHIVE_PREFIX = `{"format":"${FILES_ARCHIVE_FORMAT}"`;

/** Mira solo el principio: no descomprime una copia de datos entera. */
export function isFilesArchive(gz: Buffer): Promise<boolean> {
  return new Promise((resolve) => {
    const stream = createGunzip();
    let head = "";
    const done = () => {
      stream.destroy();
      resolve(head.startsWith(ARCHIVE_PREFIX));
    };
    stream.on("data", (chunk: Buffer) => {
      head += chunk.toString("utf8");
      if (head.length >= ARCHIVE_PREFIX.length) {
        done();
      }
    });
    stream.on("end", done);
    stream.on("error", () => resolve(false));
    stream.end(gz);
  });
}

/** `null` si no es un paquete de archivos (p. ej. una copia de datos). */
export async function unpackFilesArchive(
  gz: Buffer,
): Promise<FilesArchive | null> {
  let json: string;
  try {
    json = (
      await gunzipAsync(gz, { maxOutputLength: MAX_ARCHIVE_JSON_BYTES })
    ).toString("utf8");
  } catch {
    return null;
  }
  if (!json.startsWith(ARCHIVE_PREFIX)) {
    return null;
  }
  const archive = JSON.parse(json) as FilesArchive;
  return archive.version === 1 && Array.isArray(archive.files) ? archive : null;
}

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  heic: "image/heic",
  pdf: "application/pdf",
};

export function contentTypeOf(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

function compareRefs(a: StoredFileRef, b: StoredFileRef): number {
  return `${a.kind}:${a.key}`.localeCompare(`${b.kind}:${b.key}`);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}
