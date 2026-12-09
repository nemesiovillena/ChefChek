import { createHash } from "node:crypto";
import {
  DROPBOX_CHUNK_BYTES,
  TenantDropboxClient,
  asciiJson,
  buildDropboxAuthUrl,
  dropboxAppFromEnv,
  dropboxContentHash,
} from "./tenant-dropbox.client";
import { createPkcePair } from "./tenant-google-drive.client";

const app = {
  clientId: "cliente",
  clientSecret: "secreto",
  redirectUri: "https://app.example.com/dashboard/backups/dropbox",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const token = () => json({ access_token: "acceso", expires_in: 14400 });

describe("Cliente de Dropbox del restaurante", () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(global, "fetch");
  });

  afterEach(() => fetchMock.mockRestore());

  const calls = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body as Uint8Array | undefined,
    }));

  it("pide permiso sin conexión, con PKCE y sin enseñar el secreto", () => {
    const { challenge } = createPkcePair();
    const url = new URL(buildDropboxAuthUrl(app, "estado", challenge));

    expect(url.origin).toBe("https://www.dropbox.com");
    expect(url.searchParams.get("token_access_type")).toBe("offline");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(challenge);
    expect(url.searchParams.get("state")).toBe("estado");
    expect(url.searchParams.get("scope")).toContain("files.content.write");
    expect(url.toString()).not.toContain(app.clientSecret);
  });

  it("sin las tres variables de entorno, Dropbox no está disponible", () => {
    expect(dropboxAppFromEnv({ DROPBOX_CLIENT_ID: "x" })).toBeNull();
    expect(
      dropboxAppFromEnv({
        DROPBOX_CLIENT_ID: "x",
        DROPBOX_CLIENT_SECRET: "y",
        DROPBOX_REDIRECT_URI: "z",
      }),
    ).toEqual({ clientId: "x", clientSecret: "y", redirectUri: "z" });
  });

  it("calcula el hash de Dropbox por bloques de 4 MB", () => {
    const block = 4 * 1024 * 1024;
    const content = Buffer.alloc(block + 10, 3);
    const parts = [content.subarray(0, block), content.subarray(block)].map(
      (b) => createHash("sha256").update(b).digest(),
    );
    expect(dropboxContentHash(content)).toBe(
      createHash("sha256").update(Buffer.concat(parts)).digest("hex"),
    );
  });

  it("escapa lo que no es ASCII en la cabecera de argumentos", () => {
    expect(asciiJson({ path: "/copias/cañas.age" })).toBe(
      '{"path":"/copias/ca\\u00f1as.age"}',
    );
  });

  it("sube por bloques, sin sobrescribir, y comprueba el hash", async () => {
    const content = Buffer.alloc(DROPBOX_CHUNK_BYTES + 1000, 7);
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ session_id: "sesion" }))
      .mockResolvedValueOnce(json(null))
      .mockResolvedValueOnce(
        json({
          path_display: "/copias/copia.age",
          size: content.length,
          content_hash: dropboxContentHash(content),
        }),
      );
    const client = new TenantDropboxClient(app, "permiso");

    const result = await client.upload("/copias/copia.age", content);

    expect(result).toEqual({
      path: "/copias/copia.age",
      sha256: createHash("sha256").update(content).digest("hex"),
    });
    const [, start, append, finish] = calls();
    expect(start.url).toBe(
      "https://content.dropboxapi.com/2/files/upload_session/start",
    );
    expect(start.body?.length).toBe(DROPBOX_CHUNK_BYTES);
    expect(JSON.parse(append.headers["Dropbox-API-Arg"])).toEqual({
      cursor: { session_id: "sesion", offset: DROPBOX_CHUNK_BYTES },
      close: false,
    });
    expect(append.body?.length).toBe(1000);
    expect(JSON.parse(finish.headers["Dropbox-API-Arg"]).commit).toMatchObject({
      path: "/copias/copia.age",
      mode: "add",
      autorename: false,
    });
    expect(start.headers.Authorization).toBe("Bearer acceso");
  });

  it("rechaza el archivo si el hash de Dropbox no coincide", async () => {
    const content = Buffer.from("copia");
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ session_id: "sesion" }))
      .mockResolvedValueOnce(
        json({ size: content.length, content_hash: "otro" }),
      );
    const client = new TenantDropboxClient(app, "permiso");

    await expect(client.upload("/copias/x.age", content)).rejects.toThrow(
      "no coincide",
    );
  });

  it("pide volver a conectar si Dropbox retiró el permiso", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "invalid_grant" }, 400));
    const client = new TenantDropboxClient(app, "permiso");

    await expect(client.accountEmail()).rejects.toMatchObject({
      needsReconnect: true,
    });
  });

  it("avisa de que el Dropbox está lleno", async () => {
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ error_summary: "path/insufficient_space/.." }, 409),
      );
    const client = new TenantDropboxClient(app, "permiso");

    await expect(
      client.upload("/copias/x.age", Buffer.from("copia")),
    ).rejects.toThrow("está lleno");
  });
});
