import { createHash } from "node:crypto";
import {
  DRIVE_CHUNK_BYTES,
  GoogleDriveError,
  TenantGoogleDriveClient,
  buildGoogleAuthUrl,
  createPkcePair,
  googleDriveAppFromEnv,
} from "./tenant-google-drive.client";

const app = {
  clientId: "cliente",
  clientSecret: "secreto",
  redirectUri: "https://app.example.com/dashboard/backups/google-drive",
};
const SESSION =
  "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc";

const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
const token = () => json({ access_token: "acceso", expires_in: 3600 });
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

describe("Cliente de Google Drive del restaurante", () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(global, "fetch");
  });

  afterEach(() => fetchMock.mockRestore());

  const calls = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      url: String(url),
      method: init?.method,
      headers: (init?.headers ?? {}) as Record<string, string>,
    }));

  it("pide solo el permiso drive.file, con PKCE y acceso sin conexión", () => {
    const { verifier, challenge } = createPkcePair();
    const url = new URL(buildGoogleAuthUrl(app, "estado", challenge));

    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")).toBe(
      "https://www.googleapis.com/auth/drive.file",
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(
      createHash("sha256").update(verifier).digest("base64url"),
    );
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("state")).toBe("estado");
    expect(url.toString()).not.toContain(app.clientSecret);
  });

  it("sin las tres variables de entorno, Drive no está disponible", () => {
    expect(googleDriveAppFromEnv({ GOOGLE_DRIVE_CLIENT_ID: "x" })).toBeNull();
    expect(
      googleDriveAppFromEnv({
        GOOGLE_DRIVE_CLIENT_ID: "x",
        GOOGLE_DRIVE_CLIENT_SECRET: "y",
        GOOGLE_DRIVE_REDIRECT_URI: "z",
      }),
    ).toEqual({ clientId: "x", clientSecret: "y", redirectUri: "z" });
  });

  it("busca la carpeta por su nombre exacto, fuera de la papelera", async () => {
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ files: [{ id: "carpeta-1" }] }));
    const client = new TenantGoogleDriveClient(app, "permiso");

    await expect(client.findFolder("ChefChek-casa's-copia")).resolves.toBe(
      "carpeta-1",
    );
    const q = new URL(calls()[1].url).searchParams.get("q");
    expect(q).toBe(
      "name = 'ChefChek-casa\\'s-copia' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
    );
  });

  it("sin carpeta con ese nombre, devuelve null", async () => {
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ files: [] }));
    const client = new TenantGoogleDriveClient(app, "permiso");

    await expect(client.findFolder("ChefChek-casa-copia")).resolves.toBeNull();
  });

  it("sube por bloques y comprueba el SHA-256 que calcula Drive", async () => {
    const content = Buffer.alloc(DRIVE_CHUNK_BYTES + 1000, 7);
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({}, 200, { Location: SESSION }))
      .mockResolvedValueOnce(
        new Response(null, {
          status: 308,
          headers: { Range: `bytes=0-${DRIVE_CHUNK_BYTES - 1}` },
        }),
      )
      .mockResolvedValueOnce(
        json({
          id: "f1",
          size: String(content.length),
          sha256Checksum: sha(content),
        }),
      );

    const result = await new TenantGoogleDriveClient(app, "permiso").upload(
      "copia.age",
      "carpeta",
      content,
    );

    expect(result).toEqual({ fileId: "f1", sha256: sha(content) });
    const [, start, first, second] = calls();
    expect(start.url).toMatch(/^https:\/\/www\.googleapis\.com\/upload\//);
    expect(first.headers["Content-Range"]).toBe(
      `bytes 0-${DRIVE_CHUNK_BYTES - 1}/${content.length}`,
    );
    expect(second.headers["Content-Range"]).toBe(
      `bytes ${DRIVE_CHUNK_BYTES}-${content.length - 1}/${content.length}`,
    );
    // Con redirect «error», el fetch real lanza ante el 308 del primer bloque.
    expect(fetchMock.mock.calls[2][1].redirect).toBe("manual");
  });

  it("si se corta un bloque, pregunta a Google y sigue desde donde se quedó", async () => {
    const content = Buffer.from("copia cifrada");
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({}, 200, { Location: SESSION }))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(
        new Response(null, { status: 308, headers: { Range: "bytes=0-4" } }),
      )
      .mockResolvedValueOnce(
        json({
          id: "f1",
          size: String(content.length),
          sha256Checksum: sha(content),
        }),
      );

    await new TenantGoogleDriveClient(app, "permiso").upload(
      "copia.age",
      "carpeta",
      content,
    );

    const puts = calls().filter((c) => c.method === "PUT");
    expect(puts.map((c) => c.headers["Content-Range"])).toEqual([
      `bytes 0-${content.length - 1}/${content.length}`,
      `bytes */${content.length}`,
      `bytes 5-${content.length - 1}/${content.length}`,
    ]);
  });

  it("no da por buena una subida cuyo SHA-256 no coincide", async () => {
    const content = Buffer.from("copia cifrada");
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({}, 200, { Location: SESSION }))
      .mockResolvedValueOnce(
        json({ id: "f1", size: String(content.length), sha256Checksum: "00" }),
      );

    await expect(
      new TenantGoogleDriveClient(app, "permiso").upload("c", "d", content),
    ).rejects.toThrow("no coincide");
  });

  it("no sigue una dirección de subida que no sea de Google", async () => {
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({}, 200, { Location: "https://evil.example.com/upload" }),
      );

    await expect(
      new TenantGoogleDriveClient(app, "permiso").upload(
        "c",
        "d",
        Buffer.from("x"),
      ),
    ).rejects.toThrow("no abrió la subida");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("si Google retira el permiso, pide volver a conectar", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "invalid_grant" }, 400));

    const error = await new TenantGoogleDriveClient(app, "permiso")
      .accountEmail()
      .then(
        () => null,
        (e: unknown) => e,
      );

    expect(error).toBeInstanceOf(GoogleDriveError);
    expect((error as GoogleDriveError).needsReconnect).toBe(true);
  });

  it("explica que el Drive está lleno", async () => {
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ error: { errors: [{ reason: "storageQuotaExceeded" }] } }, 403),
      );

    await expect(
      new TenantGoogleDriveClient(app, "permiso").upload(
        "c",
        "d",
        Buffer.from("x"),
      ),
    ).rejects.toThrow("Google Drive está lleno");
  });
});
