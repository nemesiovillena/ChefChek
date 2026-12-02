import { BadRequestException } from "@nestjs/common";
import { createHash } from "node:crypto";

/**
 * Cliente de la zona de Bunny de un restaurante. A diferencia de
 * BunnyStorageService, no usa credenciales del entorno: recibe las del
 * restaurante en cada llamada y sin ellas falla.
 *
 * Solo llama a los hosts oficiales de la lista (nunca a uno escrito por el
 * usuario) y no sigue redirecciones.
 * @see https://bunny.net/docs/storage/http.md
 */
export const BUNNY_STORAGE_REGIONS = {
  de: { label: "Fráncfort (Alemania)", host: "storage.bunnycdn.com" },
  uk: { label: "Londres (Reino Unido)", host: "uk.storage.bunnycdn.com" },
  se: { label: "Estocolmo (Suecia)", host: "se.storage.bunnycdn.com" },
  ny: { label: "Nueva York (EE. UU.)", host: "ny.storage.bunnycdn.com" },
  la: { label: "Los Ángeles (EE. UU.)", host: "la.storage.bunnycdn.com" },
  sg: { label: "Singapur", host: "sg.storage.bunnycdn.com" },
  br: { label: "São Paulo (Brasil)", host: "br.storage.bunnycdn.com" },
  jh: { label: "Johannesburgo (Sudáfrica)", host: "jh.storage.bunnycdn.com" },
  syd: { label: "Sídney (Australia)", host: "syd.storage.bunnycdn.com" },
} as const;

export type BunnyRegion = keyof typeof BUNNY_STORAGE_REGIONS;

const ZONE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{2,62}$/i;
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
const SMALL_REQUEST_TIMEOUT_MS = 20_000;

export interface TenantBunnyZone {
  region: BunnyRegion;
  zoneName: string;
  password: string;
}

export function isBunnyRegion(value: string): value is BunnyRegion {
  return Object.prototype.hasOwnProperty.call(BUNNY_STORAGE_REGIONS, value);
}

export function isValidZoneName(value: string): boolean {
  return ZONE_NAME_PATTERN.test(value);
}

/** Error de Bunny sin cabeceras ni contraseña: se puede guardar y mostrar. */
export class TenantBunnyError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export function sha256Hex(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

export class TenantBunnyStorageClient {
  constructor(private readonly zone: TenantBunnyZone) {
    if (!isBunnyRegion(zone.region)) {
      throw new BadRequestException("Región de Bunny no válida.");
    }
    if (!isValidZoneName(zone.zoneName)) {
      throw new BadRequestException("Nombre de zona de Bunny no válido.");
    }
    if (!zone.password) {
      throw new BadRequestException("Falta la contraseña de la zona.");
    }
  }

  /** Bunny comprueba el Checksum y rechaza la subida si no coincide. */
  async upload(key: string, content: Buffer): Promise<{ sha256: string }> {
    const sha256 = sha256Hex(content);
    const res = await this.request(key, UPLOAD_TIMEOUT_MS, {
      method: "PUT",
      headers: {
        "Content-Type": "application/octet-stream",
        Checksum: sha256.toUpperCase(),
      },
      body: new Uint8Array(content),
    });
    if (res.status !== 201) {
      throw describeFailure(res.status, "subir");
    }
    return { sha256 };
  }

  async download(key: string): Promise<Buffer> {
    const res = await this.request(key, SMALL_REQUEST_TIMEOUT_MS, {
      method: "GET",
    });
    if (!res.ok) {
      throw describeFailure(res.status, "leer");
    }
    return Buffer.from(await res.arrayBuffer());
  }

  private async request(
    key: string,
    timeoutMs: number,
    init: RequestInit,
  ): Promise<Response> {
    const { host } = BUNNY_STORAGE_REGIONS[this.zone.region];
    const url = `https://${host}/${encodeURIComponent(this.zone.zoneName)}/${cleanKey(key)}`;
    try {
      return await fetch(url, {
        ...init,
        headers: { ...init.headers, AccessKey: this.zone.password },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new TenantBunnyError(
        timedOut
          ? "Bunny no respondió a tiempo."
          : "No se pudo conectar con Bunny.",
      );
    }
  }
}

function describeFailure(status: number, action: string): TenantBunnyError {
  if (status === 401) {
    return new TenantBunnyError(
      "Bunny rechazó la contraseña. Usa la contraseña principal de la zona (no la de solo lectura) y comprueba la región.",
      status,
    );
  }
  if (status === 404) {
    return new TenantBunnyError(
      "Bunny no encuentra la zona. Revisa el nombre y la región.",
      status,
    );
  }
  if (status === 400) {
    return new TenantBunnyError(
      "Bunny rechazó el archivo. Si se repite, revisa la zona en Bunny.",
      status,
    );
  }
  return new TenantBunnyError(
    `Bunny no permitió ${action} el archivo (código ${status}).`,
    status,
  );
}

/** Las claves se generan en el servidor; esto impide salir de la zona. */
function cleanKey(key: string): string {
  return key
    .split(/[/\\]+/)
    .filter((seg) => seg !== "" && seg !== "." && seg !== "..")
    .map(encodeURIComponent)
    .join("/");
}
