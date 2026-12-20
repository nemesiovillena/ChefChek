import { createHash, createHmac } from "node:crypto";
import { sha256Hex } from "./tenant-bunny-storage.client";

/**
 * Cliente de un almacenamiento compatible con S3 en la cuenta del restaurante
 * (Amazon S3, Cloudflare R2, Backblaze B2…). Firma cada petición con AWS
 * Signature V4 sin librerías externas.
 *
 * Solo llama a hosts de proveedores conocidos, construidos aquí a partir de la
 * región (nunca una dirección escrita por el usuario), y no sigue
 * redirecciones: así el servidor no puede usarse para llamar a otra máquina.
 * @see https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
 */
export const S3_SERVICES = {
  aws: {
    label: "Amazon S3",
    regionHint: "eu-west-3",
    host: (region: string) => `s3.${region}.amazonaws.com`,
  },
  r2: {
    label: "Cloudflare R2",
    regionHint: "auto",
    host: (_region: string, accountId?: string) =>
      `${accountId}.r2.cloudflarestorage.com`,
  },
  backblaze: {
    label: "Backblaze B2",
    regionHint: "eu-central-003",
    host: (region: string) => `s3.${region}.backblazeb2.com`,
  },
  wasabi: {
    label: "Wasabi",
    regionHint: "eu-west-1",
    host: (region: string) => `s3.${region}.wasabisys.com`,
  },
  hetzner: {
    label: "Hetzner",
    regionHint: "fsn1",
    host: (region: string) => `${region}.your-objectstorage.com`,
  },
  scaleway: {
    label: "Scaleway",
    regionHint: "fr-par",
    host: (region: string) => `s3.${region}.scw.cloud`,
  },
  digitalocean: {
    label: "DigitalOcean Spaces",
    regionHint: "fra1",
    host: (region: string) => `${region}.digitaloceanspaces.com`,
  },
} as const;

export type S3Service = keyof typeof S3_SERVICES;

const REGION_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const R2_ACCOUNT_PATTERN = /^[a-f0-9]{32}$/;
// Reglas de nombres de S3: 3-63, minúsculas, números, puntos y guiones.
const BUCKET_PATTERN = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
const SMALL_REQUEST_TIMEOUT_MS = 20_000;

export interface TenantS3Bucket {
  /** Host ya validado con s3HostFor o isAllowedS3Host. */
  host: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Error de S3 sin cabeceras ni claves: se puede guardar y mostrar. */
export class S3StorageError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export function isS3Service(value: string): value is S3Service {
  return Object.prototype.hasOwnProperty.call(S3_SERVICES, value);
}

export function isValidBucketName(value: string): boolean {
  return BUCKET_PATTERN.test(value) && !value.includes("..");
}

/**
 * Host del proveedor para esa región, o null si los datos no son válidos.
 * R2 necesita además el identificador de la cuenta de Cloudflare.
 */
export function s3HostFor(
  service: S3Service,
  region: string,
  accountId?: string,
): string | null {
  if (!REGION_PATTERN.test(region) || region.length > 30) {
    return null;
  }
  if (service === "r2" && !R2_ACCOUNT_PATTERN.test(accountId ?? "")) {
    return null;
  }
  return S3_SERVICES[service].host(region, accountId);
}

/** Proveedor al que pertenece un host guardado, o null si no es de la lista. */
export function s3ServiceOfHost(host: string): S3Service | null {
  const [first, ...rest] = host.split(".");
  for (const service of Object.keys(S3_SERVICES) as S3Service[]) {
    if (service === "r2") {
      if (
        R2_ACCOUNT_PATTERN.test(first) &&
        rest.join(".") === "r2.cloudflarestorage.com"
      ) {
        return service;
      }
      continue;
    }
    // La región va primero en Hetzner y DigitalOcean; tras «s3.» en el resto.
    const region =
      service === "hetzner" || service === "digitalocean" ? first : rest[0];
    if (region && s3HostFor(service, region) === host) {
      return service;
    }
  }
  return null;
}

/** Vuelve a comprobar un host guardado antes de usarlo. */
export function isAllowedS3Host(host: string): boolean {
  return s3ServiceOfHost(host) !== null;
}

export class TenantS3StorageClient {
  constructor(private readonly target: TenantS3Bucket) {
    if (!isAllowedS3Host(target.host)) {
      throw new S3StorageError("Proveedor de almacenamiento no admitido.");
    }
    if (!isValidBucketName(target.bucket)) {
      throw new S3StorageError("Nombre del bucket no válido.");
    }
    if (!target.accessKeyId || !target.secretAccessKey) {
      throw new S3StorageError("Faltan las claves de acceso.");
    }
  }

  /**
   * El hash firmado del contenido obliga al proveedor a comprobarlo: si llega
   * distinto, rechaza la subida.
   */
  async upload(key: string, content: Buffer): Promise<{ sha256: string }> {
    const sha256 = sha256Hex(content);
    const res = await this.request(
      "PUT",
      key,
      sha256,
      UPLOAD_TIMEOUT_MS,
      {
        "content-type": "application/octet-stream",
      },
      content,
    );
    if (!res.ok) {
      throw await describeFailure(res, "subir");
    }
    return { sha256 };
  }

  async download(key: string): Promise<Buffer> {
    const res = await this.request(
      "GET",
      key,
      sha256Hex(Buffer.alloc(0)),
      SMALL_REQUEST_TIMEOUT_MS,
    );
    if (!res.ok) {
      throw await describeFailure(res, "leer");
    }
    return Buffer.from(await res.arrayBuffer());
  }

  private async request(
    method: "GET" | "PUT",
    key: string,
    payloadSha256: string,
    timeoutMs: number,
    extraHeaders: Record<string, string> = {},
    body?: Buffer,
  ): Promise<Response> {
    const { host, path } = this.locate(key);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const headers: Record<string, string> = {
      ...extraHeaders,
      host,
      "x-amz-content-sha256": payloadSha256,
      "x-amz-date": amzDate,
    };
    headers.authorization = this.authorization(
      method,
      path,
      headers,
      payloadSha256,
      amzDate,
    );
    // fetch pone el host él mismo; firmarlo basta.
    const { host: _host, ...sent } = headers;
    try {
      return await fetch(`https://${host}${path}`, {
        method,
        headers: sent,
        body: body ? new Uint8Array(body) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new S3StorageError(
        timedOut
          ? "El almacenamiento no respondió a tiempo."
          : "No se pudo conectar con el almacenamiento.",
      );
    }
  }

  /**
   * Amazon prefiere el bucket en el host; con puntos en el nombre el
   * certificado no vale, así que entonces va en la ruta, como en el resto.
   */
  private locate(key: string): { host: string; path: string } {
    const { host, bucket } = this.target;
    const objectPath = cleanKey(key);
    if (host.endsWith(".amazonaws.com") && !bucket.includes(".")) {
      return { host: `${bucket}.${host}`, path: `/${objectPath}` };
    }
    return { host, path: `/${bucket}/${objectPath}` };
  }

  private authorization(
    method: string,
    path: string,
    headers: Record<string, string>,
    payloadSha256: string,
    amzDate: string,
  ): string {
    const day = amzDate.slice(0, 8);
    const scope = `${day}/${this.target.region}/s3/aws4_request`;
    const names = Object.keys(headers)
      .map((name) => name.toLowerCase())
      .sort();
    const canonicalHeaders = names
      .map((name) => `${name}:${headers[name].trim()}\n`)
      .join("");
    const signedHeaders = names.join(";");
    const canonicalRequest = [
      method,
      path,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadSha256,
    ].join("\n");
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      scope,
      createHash("sha256").update(canonicalRequest).digest("hex"),
    ].join("\n");
    let signingKey: Buffer = hmac(`AWS4${this.target.secretAccessKey}`, day);
    for (const part of [this.target.region, "s3", "aws4_request"]) {
      signingKey = hmac(signingKey, part);
    }
    const signature = createHmac("sha256", signingKey)
      .update(stringToSign)
      .digest("hex");
    return `AWS4-HMAC-SHA256 Credential=${this.target.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  }
}

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

/** Lee el código de error de S3 (XML) y lo traduce sin enseñar claves. */
async function describeFailure(
  res: Response,
  action: string,
): Promise<S3StorageError> {
  const text = await res.text().catch(() => "");
  const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1] ?? "";
  const detail = /<Message>([^<]+)<\/Message>/.exec(text)?.[1] ?? "";
  const status = res.status;
  // Backblaze responde AccessDenied cuando la clave secreta no cuadra.
  if (
    code === "SignatureDoesNotMatch" ||
    status === 401 ||
    (code === "AccessDenied" && /signature/i.test(detail))
  ) {
    return new S3StorageError(
      "El almacenamiento rechazó la clave secreta. Revísala.",
      status,
    );
  }
  // Una clave de otra región tampoco existe en esta.
  if (code === "InvalidAccessKeyId") {
    return new S3StorageError(
      "El almacenamiento no reconoce el ID de la clave en esa región. Revisa el ID y la región.",
      status,
    );
  }
  if (code === "NoSuchBucket") {
    return new S3StorageError(
      "No existe ese bucket. Revisa el nombre y la región.",
      status,
    );
  }
  if (
    code === "PermanentRedirect" ||
    code === "AuthorizationHeaderMalformed" ||
    code === "IllegalLocationConstraintException"
  ) {
    return new S3StorageError(
      "El bucket está en otra región. Revisa la región.",
      status,
    );
  }
  if (code === "AccessDenied" || status === 403) {
    return new S3StorageError(
      `Las claves no tienen permiso para ${action} en ese bucket. Dales permiso de escritura y lectura.`,
      status,
    );
  }
  if (code === "QuotaExceeded" || code === "StorageLimitExceeded") {
    return new S3StorageError(
      "El almacenamiento está lleno. Libera espacio o amplía el plan.",
      status,
    );
  }
  return new S3StorageError(
    `El almacenamiento no permitió ${action} el archivo (código ${status}).`,
    status,
  );
}

/**
 * Las claves se generan en el servidor; esto impide salir del bucket y
 * codifica cada tramo como pide la firma de S3 (RFC 3986).
 */
function cleanKey(key: string): string {
  return key
    .split(/[/\\]+/)
    .filter((seg) => seg !== "" && seg !== "." && seg !== "..")
    .map((seg) =>
      encodeURIComponent(seg).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join("/");
}
