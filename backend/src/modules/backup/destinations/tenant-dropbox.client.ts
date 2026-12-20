import { createHash } from "node:crypto";

/**
 * Cliente de Dropbox para las copias del restaurante. Solo habla con los hosts
 * oficiales de Dropbox. La app es de tipo «carpeta de la app»: ChefChek solo
 * ve su carpeta dentro de Apps/, nunca el resto del Dropbox. Las rutas son
 * relativas a esa carpeta.
 */
const AUTH_URL = "https://www.dropbox.com/oauth2/authorize";
const TOKEN_URL = "https://api.dropboxapi.com/oauth2/token";
const API_URL = "https://api.dropboxapi.com/2";
const CONTENT_URL = "https://content.dropboxapi.com/2";
export const DROPBOX_SCOPES =
  "account_info.read files.content.write files.content.read";

/** Bloque de subida: múltiplo de 4 MB, como los bloques del hash de Dropbox. */
export const DROPBOX_CHUNK_BYTES = 8 * 1024 * 1024;
const HASH_BLOCK_BYTES = 4 * 1024 * 1024;
const SMALL_REQUEST_TIMEOUT_MS = 30_000;
const CHUNK_TIMEOUT_MS = 5 * 60_000;
/** El token de acceso dura unas 4 h; se renueva un poco antes. */
const TOKEN_MARGIN_MS = 60_000;

export class DropboxError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** Dropbox ha retirado el permiso: hace falta volver a conectar. */
    readonly needsReconnect = false,
  ) {
    super(message);
    this.name = "DropboxError";
  }
}

export interface DropboxApp {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Datos de la app de Dropbox del servidor, o null si no está configurada. */
export function dropboxAppFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): DropboxApp | null {
  const clientId = env.DROPBOX_CLIENT_ID?.trim();
  const clientSecret = env.DROPBOX_CLIENT_SECRET?.trim();
  const redirectUri = env.DROPBOX_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) {
    return null;
  }
  return { clientId, clientSecret, redirectUri };
}

export function buildDropboxAuthUrl(
  app: DropboxApp,
  state: string,
  codeChallenge: string,
): string {
  const params = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: app.redirectUri,
    response_type: "code",
    // «offline» da un refresh token que no caduca.
    token_access_type: "offline",
    scope: DROPBOX_SCOPES,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${params.toString()}`;
}

/** Cambia el código de Dropbox por un refresh token. */
export async function exchangeDropboxCode(
  app: DropboxApp,
  code: string,
  codeVerifier: string,
): Promise<{ refreshToken: string }> {
  const res = await dropboxFetch(TOKEN_URL, SMALL_REQUEST_TIMEOUT_MS, {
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
    throw new DropboxError(
      "Dropbox no ha dado permiso. Vuelve a pulsar «Conectar Dropbox».",
      res.status,
    );
  }
  return { refreshToken: body.refresh_token };
}

/**
 * Hash de contenido de Dropbox: SHA-256 de la concatenación de los SHA-256 de
 * cada bloque de 4 MB. Es el que Dropbox devuelve al guardar el archivo.
 */
export function dropboxContentHash(content: Buffer): string {
  const blocks: Buffer[] = [];
  for (let offset = 0; offset < content.length; offset += HASH_BLOCK_BYTES) {
    blocks.push(
      createHash("sha256")
        .update(content.subarray(offset, offset + HASH_BLOCK_BYTES))
        .digest(),
    );
  }
  return createHash("sha256").update(Buffer.concat(blocks)).digest("hex");
}

export interface DropboxUploadResult {
  path: string;
  sha256: string;
}

export class TenantDropboxClient {
  private accessToken: string | null = null;
  private accessTokenExpiresAt = 0;

  constructor(
    private readonly app: DropboxApp,
    private readonly refreshToken: string,
  ) {
    if (!refreshToken) {
      throw new DropboxError("Falta el permiso de Dropbox.");
    }
  }

  /** Correo de la cuenta conectada, para que el restaurante la reconozca. */
  async accountEmail(): Promise<string | null> {
    const res = await this.rpc("users/get_current_account", null);
    const body = (await res.json()) as { email?: string };
    return body.email ?? null;
  }

  /**
   * Subida por bloques en una sesión de Dropbox. Nunca sobrescribe: si ya
   * existe un archivo con ese nombre, falla. Al final se compara el hash que
   * calcula Dropbox con el del archivo enviado.
   */
  async upload(path: string, content: Buffer): Promise<DropboxUploadResult> {
    const sha256 = createHash("sha256").update(content).digest("hex");
    const first = content.subarray(0, DROPBOX_CHUNK_BYTES);
    const start = await this.content(
      "files/upload_session/start",
      { close: false },
      first,
    );
    const { session_id: sessionId } = (await start.json()) as {
      session_id?: string;
    };
    if (!sessionId) {
      throw new DropboxError("Dropbox no abrió la subida.");
    }
    let offset = first.length;
    while (offset < content.length) {
      const chunk = content.subarray(offset, offset + DROPBOX_CHUNK_BYTES);
      await this.content(
        "files/upload_session/append_v2",
        { cursor: { session_id: sessionId, offset }, close: false },
        chunk,
      );
      offset += chunk.length;
    }
    const finish = await this.content(
      "files/upload_session/finish",
      {
        cursor: { session_id: sessionId, offset },
        commit: { path, mode: "add", autorename: false, mute: true },
      },
      Buffer.alloc(0),
    );
    const file = (await finish.json()) as {
      path_display?: string;
      size?: number;
      content_hash?: string;
    };
    if (file.size !== content.length) {
      throw new DropboxError("Dropbox guardó un archivo de otro tamaño.");
    }
    if (file.content_hash !== dropboxContentHash(content)) {
      throw new DropboxError(
        "El archivo guardado en Dropbox no coincide con la copia.",
      );
    }
    return { path: file.path_display ?? path, sha256 };
  }

  async download(path: string): Promise<Buffer> {
    const res = await this.content("files/download", { path }, null);
    return Buffer.from(await res.arrayBuffer());
  }

  async deleteFile(path: string): Promise<void> {
    await this.rpc("files/delete_v2", { path }, [409]);
  }

  /** Retira el permiso: invalida este refresh token y sus tokens de acceso. */
  async revoke(): Promise<void> {
    await this.rpc("auth/token/revoke", null);
  }

  /** Llamada RPC: argumentos en JSON en el cuerpo. */
  private async rpc(
    endpoint: string,
    args: unknown,
    allowed: number[] = [],
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${await this.token()}`,
    };
    if (args !== null) {
      headers["Content-Type"] = "application/json";
    }
    const res = await dropboxFetch(
      `${API_URL}/${endpoint}`,
      SMALL_REQUEST_TIMEOUT_MS,
      {
        method: "POST",
        headers,
        body: args === null ? undefined : JSON.stringify(args),
      },
    );
    if (!res.ok && !allowed.includes(res.status)) {
      throw describeFailure(res.status, await errorSummary(res));
    }
    return res;
  }

  /** Llamada de contenido: argumentos en la cabecera, datos en el cuerpo. */
  private async content(
    endpoint: string,
    args: unknown,
    data: Buffer | null,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${await this.token()}`,
      "Dropbox-API-Arg": asciiJson(args),
    };
    if (data) {
      headers["Content-Type"] = "application/octet-stream";
    }
    const res = await dropboxFetch(
      `${CONTENT_URL}/${endpoint}`,
      data ? CHUNK_TIMEOUT_MS : SMALL_REQUEST_TIMEOUT_MS,
      {
        method: "POST",
        headers,
        body: data ? new Uint8Array(data) : undefined,
      },
    );
    if (!res.ok) {
      throw describeFailure(res.status, await errorSummary(res));
    }
    return res;
  }

  private async token(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt) {
      return this.accessToken;
    }
    const res = await dropboxFetch(TOKEN_URL, SMALL_REQUEST_TIMEOUT_MS, {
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
      throw new DropboxError(
        "Dropbox ha retirado el permiso de ChefChek. Vuelve a conectar Dropbox.",
        res.status,
        true,
      );
    }
    if (!res.ok || !body.access_token) {
      throw new DropboxError(
        `Dropbox no dio acceso (código ${res.status}).`,
        res.status,
      );
    }
    this.accessToken = body.access_token;
    this.accessTokenExpiresAt =
      Date.now() + (body.expires_in ?? 14_400) * 1000 - TOKEN_MARGIN_MS;
    return this.accessToken;
  }
}

/** La cabecera Dropbox-API-Arg solo admite ASCII: el resto va escapado. */
export function asciiJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-￿]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

async function dropboxFetch(
  url: string,
  timeoutMs: number,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new DropboxError(
      timedOut
        ? "Dropbox no respondió a tiempo."
        : "No se pudo conectar con Dropbox.",
    );
  }
}

/** Solo el resumen de error de Dropbox, nunca el cuerpo entero. */
async function errorSummary(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as {
    error_summary?: string;
  } | null;
  return body?.error_summary ?? "";
}

function describeFailure(status: number, summary: string): DropboxError {
  if (summary.includes("insufficient_space")) {
    return new DropboxError(
      "Tu Dropbox está lleno. Libera espacio o amplía el almacenamiento.",
      status,
    );
  }
  if (status === 401) {
    return new DropboxError(
      "Dropbox ha retirado el permiso de ChefChek. Vuelve a conectar Dropbox.",
      status,
      true,
    );
  }
  if (status === 409 && summary.includes("conflict")) {
    return new DropboxError(
      "Ya hay un archivo con ese nombre en Dropbox; no se sobrescribe.",
      status,
    );
  }
  if (status === 409 && summary.includes("not_found")) {
    return new DropboxError("No se encuentra el archivo en Dropbox.", status);
  }
  if (status === 403) {
    return new DropboxError(
      "Dropbox no permite guardar la copia. Vuelve a conectar Dropbox.",
      status,
      true,
    );
  }
  return new DropboxError(
    `Dropbox respondió con un error (código ${status}).`,
    status,
  );
}
