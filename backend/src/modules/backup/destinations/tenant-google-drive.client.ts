import { createHash, randomBytes } from "node:crypto";

/**
 * Cliente de Google Drive para las copias del restaurante. Solo habla con los
 * hosts oficiales de Google y solo con el permiso `drive.file`: ChefChek ve
 * únicamente los archivos que ha creado él.
 */
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const DRIVE_URL = "https://www.googleapis.com/drive/v3";
const UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";
export const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const FOLDER_MIME = "application/vnd.google-apps.folder";

/** Lleva el restaurante para no mezclar copias de varios en un mismo Drive. */
export function driveFolderName(tenantSlug: string): string {
  return `ChefChek-${tenantSlug}-copia-seguridad`;
}

/** Múltiplo de 256 KB, como exige la subida reanudable de Google. */
export const DRIVE_CHUNK_BYTES = 32 * 256 * 1024;
const CHUNK_RETRIES = 3;
const SMALL_REQUEST_TIMEOUT_MS = 30_000;
const CHUNK_TIMEOUT_MS = 5 * 60_000;
/** El token de acceso dura 1 h; se renueva un poco antes. */
const TOKEN_MARGIN_MS = 60_000;

export class GoogleDriveError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** Google ha retirado el permiso: hace falta volver a conectar. */
    readonly needsReconnect = false,
  ) {
    super(message);
    this.name = "GoogleDriveError";
  }
}

export interface GoogleDriveApp {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Datos de la app de Google del servidor, o null si no está configurada. */
export function googleDriveAppFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): GoogleDriveApp | null {
  const clientId = env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const redirectUri = env.GOOGLE_DRIVE_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) {
    return null;
  }
  return { clientId, clientSecret, redirectUri };
}

/** PKCE (S256): el verificador se queda en el servidor. */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function buildGoogleAuthUrl(
  app: GoogleDriveApp,
  state: string,
  codeChallenge: string,
): string {
  const params = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: app.redirectUri,
    response_type: "code",
    scope: GOOGLE_DRIVE_SCOPE,
    access_type: "offline",
    // Sin «consent», Google no repite el refresh token al reconectar.
    prompt: "consent",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${params.toString()}`;
}

/** Cambia el código de Google por un refresh token. */
export async function exchangeGoogleCode(
  app: GoogleDriveApp,
  code: string,
  codeVerifier: string,
): Promise<{ refreshToken: string; scope: string }> {
  const res = await googleFetch(TOKEN_URL, SMALL_REQUEST_TIMEOUT_MS, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      code_verifier: codeVerifier,
      client_id: app.clientId,
      client_secret: app.clientSecret,
      redirect_uri: app.redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, string>;
  if (!res.ok || !body.refresh_token) {
    throw new GoogleDriveError(
      "Google no ha dado permiso. Vuelve a pulsar «Conectar Google Drive».",
      res.status,
    );
  }
  return { refreshToken: body.refresh_token, scope: body.scope ?? "" };
}

/** Retira el permiso en Google. Si falla, el token se borra igualmente. */
export async function revokeGoogleToken(refreshToken: string): Promise<void> {
  await googleFetch(REVOKE_URL, SMALL_REQUEST_TIMEOUT_MS, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: refreshToken }),
  });
}

export interface DriveUploadResult {
  fileId: string;
  sha256: string;
}

export class TenantGoogleDriveClient {
  private accessToken: string | null = null;
  private accessTokenExpiresAt = 0;

  constructor(
    private readonly app: GoogleDriveApp,
    private readonly refreshToken: string,
  ) {
    if (!refreshToken) {
      throw new GoogleDriveError("Falta el permiso de Google Drive.");
    }
  }

  /** Correo de la cuenta conectada, para que el restaurante la reconozca. */
  async accountEmail(): Promise<string | null> {
    const res = await this.api(`${DRIVE_URL}/about?fields=user(emailAddress)`, {
      method: "GET",
    });
    const body = (await res.json()) as { user?: { emailAddress?: string } };
    return body.user?.emailAddress ?? null;
  }

  async createFolder(name: string): Promise<string> {
    const res = await this.api(`${DRIVE_URL}/files?fields=id`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        mimeType: FOLDER_MIME,
      }),
    });
    const { id } = (await res.json()) as { id?: string };
    if (!id) {
      throw new GoogleDriveError("Google Drive no creó la carpeta.");
    }
    return id;
  }

  /**
   * Carpeta con ese nombre exacto, fuera de la papelera. Con `drive.file` solo
   * aparecen las que creó ChefChek, así que nunca se adopta una ajena.
   */
  async findFolder(name: string): Promise<string | null> {
    const escaped = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const q = `name = '${escaped}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
    const params = new URLSearchParams({
      q,
      fields: "files(id)",
      orderBy: "createdTime",
      pageSize: "1",
    });
    const res = await this.api(`${DRIVE_URL}/files?${params.toString()}`, {
      method: "GET",
    });
    const body = (await res.json()) as { files?: { id?: string }[] };
    return body.files?.[0]?.id ?? null;
  }

  /** La carpeta sigue existiendo y no está en la papelera. */
  async folderExists(folderId: string): Promise<boolean> {
    const res = await this.api(
      `${DRIVE_URL}/files/${encodeURIComponent(folderId)}?fields=id,trashed`,
      { method: "GET" },
      [404],
    );
    if (res.status === 404) {
      return false;
    }
    const body = (await res.json()) as { trashed?: boolean };
    return !body.trashed;
  }

  /**
   * Subida reanudable por bloques. Si se corta un bloque, se pregunta a Google
   * cuánto ha recibido y se sigue desde ahí. Al final se compara el SHA-256
   * que calcula Drive con el del archivo enviado.
   */
  async upload(
    name: string,
    folderId: string,
    content: Buffer,
  ): Promise<DriveUploadResult> {
    const sha256 = createHash("sha256").update(content).digest("hex");
    const total = content.length;
    const start = await this.api(
      `${UPLOAD_URL}?uploadType=resumable&fields=id,size,sha256Checksum`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": "application/octet-stream",
          "X-Upload-Content-Length": String(total),
        },
        body: JSON.stringify({ name, parents: [folderId] }),
      },
    );
    const session = start.headers.get("location");
    if (!session?.startsWith(`${UPLOAD_URL}?`)) {
      throw new GoogleDriveError("Google Drive no abrió la subida.");
    }

    let offset = 0;
    let failures = 0;
    for (;;) {
      const end = Math.min(offset + DRIVE_CHUNK_BYTES, total);
      let res: Response;
      try {
        res = await this.put(
          session,
          content.subarray(offset, end),
          total === 0 ? `bytes */0` : `bytes ${offset}-${end - 1}/${total}`,
        );
      } catch (error) {
        failures += 1;
        if (failures > CHUNK_RETRIES) {
          throw error;
        }
        res = await this.put(session, Buffer.alloc(0), `bytes */${total}`);
      }
      if (res.status === 200 || res.status === 201) {
        const file = (await res.json()) as {
          id?: string;
          size?: string;
          sha256Checksum?: string;
        };
        if (!file.id || Number(file.size) !== total) {
          throw new GoogleDriveError(
            "Google Drive guardó un archivo de otro tamaño.",
          );
        }
        if (file.sha256Checksum?.toLowerCase() !== sha256) {
          throw new GoogleDriveError(
            "El archivo guardado en Google Drive no coincide con la copia.",
          );
        }
        return { fileId: file.id, sha256 };
      }
      if (res.status !== 308) {
        throw describeFailure(res.status, await errorReason(res));
      }
      // 308: Google indica hasta qué byte ha recibido (sin cabecera, ninguno).
      const range = res.headers.get("range");
      offset = range ? Number(range.split("-")[1]) + 1 : 0;
    }
  }

  async download(fileId: string): Promise<Buffer> {
    const res = await this.api(
      `${DRIVE_URL}/files/${encodeURIComponent(fileId)}?alt=media`,
      { method: "GET" },
    );
    return Buffer.from(await res.arrayBuffer());
  }

  async deleteFile(fileId: string): Promise<void> {
    await this.api(
      `${DRIVE_URL}/files/${encodeURIComponent(fileId)}`,
      { method: "DELETE" },
      [404],
    );
  }

  private async put(
    session: string,
    chunk: Buffer,
    contentRange: string,
  ): Promise<Response> {
    return googleFetch(session, CHUNK_TIMEOUT_MS, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${await this.token()}`,
        "Content-Range": contentRange,
      },
      body: new Uint8Array(chunk),
    });
  }

  /** Petición a Drive con el token de acceso; lanza si Google responde error. */
  private async api(
    url: string,
    init: RequestInit,
    allowed: number[] = [],
  ): Promise<Response> {
    const res = await googleFetch(url, SMALL_REQUEST_TIMEOUT_MS, {
      ...init,
      headers: {
        ...init.headers,
        Authorization: `Bearer ${await this.token()}`,
      },
    });
    if (!res.ok && !allowed.includes(res.status)) {
      throw describeFailure(res.status, await errorReason(res));
    }
    return res;
  }

  private async token(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt) {
      return this.accessToken;
    }
    const res = await googleFetch(TOKEN_URL, SMALL_REQUEST_TIMEOUT_MS, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.app.clientId,
        client_secret: this.app.clientSecret,
        refresh_token: this.refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
    };
    if (body.error === "invalid_grant") {
      throw new GoogleDriveError(
        "Google ha retirado el permiso de ChefChek. Vuelve a conectar Google Drive.",
        res.status,
        true,
      );
    }
    if (!res.ok || !body.access_token) {
      throw new GoogleDriveError(
        `Google no dio acceso a Drive (código ${res.status}).`,
        res.status,
      );
    }
    this.accessToken = body.access_token;
    this.accessTokenExpiresAt =
      Date.now() + (body.expires_in ?? 3600) * 1000 - TOKEN_MARGIN_MS;
    return this.accessToken;
  }
}

async function googleFetch(
  url: string,
  timeoutMs: number,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      // Nunca se sigue una redirección, pero tampoco se rechaza: Google
      // responde 308 a cada bloque intermedio de la subida reanudable, y con
      // «error» fetch lo convierte en fallo de red.
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new GoogleDriveError(
      timedOut
        ? "Google Drive no respondió a tiempo."
        : "No se pudo conectar con Google Drive.",
    );
  }
}

/** Solo el código de motivo de Google, nunca el cuerpo entero. */
async function errorReason(res: Response): Promise<string | undefined> {
  const body = (await res.json().catch(() => null)) as {
    error?: { errors?: { reason?: string }[] };
  } | null;
  return body?.error?.errors?.[0]?.reason;
}

function describeFailure(status: number, reason?: string): GoogleDriveError {
  if (reason === "storageQuotaExceeded" || reason === "quotaExceeded") {
    return new GoogleDriveError(
      "Tu Google Drive está lleno. Libera espacio o amplía el almacenamiento.",
      status,
    );
  }
  if (status === 401) {
    return new GoogleDriveError(
      "Google ha retirado el permiso de ChefChek. Vuelve a conectar Google Drive.",
      status,
      true,
    );
  }
  if (status === 404) {
    return new GoogleDriveError(
      "No se encuentra la carpeta de las copias en Google Drive. Vuelve a conectar Google Drive.",
      status,
      true,
    );
  }
  if (
    status === 403 &&
    reason !== "rateLimitExceeded" &&
    reason !== "userRateLimitExceeded"
  ) {
    return new GoogleDriveError(
      "Google Drive no permite guardar la copia. Vuelve a conectar Google Drive.",
      status,
      true,
    );
  }
  return new GoogleDriveError(
    `Google Drive respondió con un error (código ${status}).`,
    status === 403 ? 503 : status,
  );
}
