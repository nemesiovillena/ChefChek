import {
  TenantBunnyError,
  TenantBunnyStorageClient,
  sha256Hex,
} from "./tenant-bunny-storage.client";

describe("Cliente de la zona de Bunny del restaurante", () => {
  const fetchMock = jest.fn();
  const zone = {
    region: "de" as const,
    zoneName: "mis-copias",
    password: "secreta",
  };

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it("sube al host oficial de la región, con checksum y sin seguir redirecciones", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 201 }));
    const content = Buffer.from("cifrado");

    const result = await new TenantBunnyStorageClient({
      ...zone,
      region: "uk",
    }).upload("chefchek-copias/2026-12/a b.age", content);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://uk.storage.bunnycdn.com/mis-copias/chefchek-copias/2026-12/a%20b.age",
    );
    expect(init.redirect).toBe("error");
    expect(init.headers.AccessKey).toBe("secreta");
    expect(init.headers.Checksum).toBe(sha256Hex(content).toUpperCase());
    expect(result.sha256).toBe(sha256Hex(content));
  });

  it("no sale de la zona aunque la ruta lleve ..", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 201 }));
    await new TenantBunnyStorageClient(zone).upload(
      "../../otra/x.age",
      Buffer.from("x"),
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://storage.bunnycdn.com/mis-copias/otra/x.age",
    );
  });

  it("rechaza regiones, zonas y contraseñas no válidas antes de llamar a nadie", () => {
    expect(
      () =>
        new TenantBunnyStorageClient({
          ...zone,
          region: "evil.example.com" as never,
        }),
    ).toThrow("Región");
    expect(
      () => new TenantBunnyStorageClient({ ...zone, zoneName: "zona/../otra" }),
    ).toThrow("zona");
    expect(
      () => new TenantBunnyStorageClient({ ...zone, password: "" }),
    ).toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("solo da por buena la subida con 201", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    await expect(
      new TenantBunnyStorageClient(zone).upload("x.age", Buffer.from("x")),
    ).rejects.toBeInstanceOf(TenantBunnyError);
  });

  it("explica la contraseña de solo lectura sin repetir la contraseña", async () => {
    fetchMock.mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const error = await new TenantBunnyStorageClient(zone)
      .upload("x.age", Buffer.from("x"))
      .then(
        () => null,
        (e: TenantBunnyError) => e,
      );
    if (!error) {
      throw new Error("debía fallar");
    }

    expect(error.status).toBe(401);
    expect(error.message).toContain("solo lectura");
    expect(error.message).not.toContain("secreta");
  });

  it("convierte un fallo de red o una redirección en un error sin detalles", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed: redirect"));
    const error = await new TenantBunnyStorageClient(zone)
      .download("x.age")
      .then(
        () => null,
        (e: TenantBunnyError) => e,
      );
    if (!error) {
      throw new Error("debía fallar");
    }

    expect(error).toBeInstanceOf(TenantBunnyError);
    expect(error.status).toBeUndefined();
    expect(error.message).toBe("No se pudo conectar con Bunny.");
  });
});
