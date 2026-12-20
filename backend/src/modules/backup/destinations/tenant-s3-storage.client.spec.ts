import { sha256Hex } from "./tenant-bunny-storage.client";
import {
  S3StorageError,
  TenantS3StorageClient,
  isAllowedS3Host,
  s3HostFor,
  s3ServiceOfHost,
} from "./tenant-s3-storage.client";

describe("Cliente S3 del restaurante", () => {
  const fetchMock = jest.fn();
  const r2Host = "0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";
  const target = {
    host: r2Host,
    region: "auto",
    bucket: "copias-casa",
    accessKeyId: "AKID",
    secretAccessKey: "s3cr3t-valor",
  };

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  describe("firma AWS Signature V4 (ejemplos publicados por Amazon)", () => {
    const amazon = new TenantS3StorageClient({
      host: "s3.us-east-1.amazonaws.com",
      region: "us-east-1",
      bucket: "examplebucket",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    }) as any;

    it("GET de un objeto", () => {
      const auth = amazon.authorization(
        "GET",
        "/test.txt",
        {
          host: "examplebucket.s3.amazonaws.com",
          range: "bytes=0-9",
          "x-amz-content-sha256": sha256Hex(Buffer.alloc(0)),
          "x-amz-date": "20130524T000000Z",
        },
        sha256Hex(Buffer.alloc(0)),
        "20130524T000000Z",
      );
      expect(auth).toBe(
        "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
      );
    });

    it("PUT de un objeto con caracteres que hay que codificar", () => {
      const payload = sha256Hex(Buffer.from("Welcome to Amazon S3."));
      const auth = amazon.authorization(
        "PUT",
        "/test%24file.text",
        {
          host: "examplebucket.s3.amazonaws.com",
          date: "Fri, 24 May 2013 00:00:00 GMT",
          "x-amz-content-sha256": payload,
          "x-amz-date": "20130524T000000Z",
          "x-amz-storage-class": "REDUCED_REDUNDANCY",
        },
        payload,
        "20130524T000000Z",
      );
      expect(auth).toContain(
        "Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd",
      );
    });
  });

  it("sube al host del proveedor con el hash firmado y sin seguir redirecciones", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    const content = Buffer.from("cifrado");

    const result = await new TenantS3StorageClient(target).upload(
      "chefchek-copias/2026-12/a b(1).age",
      content,
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      `https://${r2Host}/copias-casa/chefchek-copias/2026-12/a%20b%281%29.age`,
    );
    expect(init.method).toBe("PUT");
    expect(init.redirect).toBe("error");
    expect(init.headers["x-amz-content-sha256"]).toBe(sha256Hex(content));
    expect(init.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
    expect(init.headers.host).toBeUndefined();
    expect(JSON.stringify(init.headers)).not.toContain("s3cr3t-valor");
    expect(result.sha256).toBe(sha256Hex(content));
  });

  it("en Amazon pone el bucket en el host, salvo si lleva puntos", async () => {
    fetchMock.mockImplementation(
      async () => new Response("ok", { status: 200 }),
    );
    const host = "s3.eu-west-3.amazonaws.com";

    await new TenantS3StorageClient({
      ...target,
      host,
      region: "eu-west-3",
    }).download("a.age");
    await new TenantS3StorageClient({
      ...target,
      host,
      region: "eu-west-3",
      bucket: "copias.casa",
    }).download("a.age");

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://copias-casa.s3.eu-west-3.amazonaws.com/a.age",
    );
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://s3.eu-west-3.amazonaws.com/copias.casa/a.age",
    );
  });

  it("no sale del bucket aunque la ruta lleve ..", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    await new TenantS3StorageClient(target).upload(
      "../../otro-bucket/x.age",
      Buffer.from("x"),
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      `https://${r2Host}/copias-casa/otro-bucket/x.age`,
    );
  });

  it("traduce los errores de S3 sin enseñar claves", async () => {
    const cases: Array<[number, string, RegExp]> = [
      [403, "InvalidAccessKeyId", /no reconoce el ID de la clave/],
      [403, "SignatureDoesNotMatch", /rechazó la clave secreta/],
      [404, "NoSuchBucket", /No existe ese bucket/],
      [301, "PermanentRedirect", /otra región/],
      [403, "AccessDenied", /no tienen permiso para subir/],
    ];
    // Backblaze: clave secreta mala llega como AccessDenied.
    fetchMock.mockResolvedValueOnce(
      new Response(
        "<Error><Code>AccessDenied</Code><Message>Signature validation failed</Message></Error>",
        { status: 403 },
      ),
    );
    const b2 = await new TenantS3StorageClient(target)
      .upload("a.age", Buffer.from("x"))
      .catch((e) => e);
    expect(b2.message).toMatch(/rechazó la clave secreta/);
    for (const [status, code, message] of cases) {
      fetchMock.mockResolvedValueOnce(
        new Response(`<Error><Code>${code}</Code></Error>`, { status }),
      );
      const error = await new TenantS3StorageClient(target)
        .upload("a.age", Buffer.from("x"))
        .catch((e) => e);
      expect(error).toBeInstanceOf(S3StorageError);
      expect(error.message).toMatch(message);
      expect(error.message).not.toContain("s3cr3t-valor");
    }
  });

  describe("solo hosts de proveedores conocidos", () => {
    it("construye el host de cada proveedor", () => {
      expect(s3HostFor("aws", "eu-west-3")).toBe("s3.eu-west-3.amazonaws.com");
      expect(s3HostFor("backblaze", "eu-central-003")).toBe(
        "s3.eu-central-003.backblazeb2.com",
      );
      expect(s3HostFor("hetzner", "fsn1")).toBe("fsn1.your-objectstorage.com");
      expect(s3HostFor("r2", "auto", "0123456789abcdef0123456789abcdef")).toBe(
        r2Host,
      );
    });

    it("rechaza regiones o cuentas que cambiarían el host", () => {
      expect(s3HostFor("aws", "evil.com/x")).toBeNull();
      expect(s3HostFor("aws", "127.0.0.1")).toBeNull();
      expect(s3HostFor("r2", "auto", "localhost")).toBeNull();
      expect(s3HostFor("r2", "auto")).toBeNull();
    });

    it("vuelve a comprobar el host guardado", () => {
      expect(isAllowedS3Host(r2Host)).toBe(true);
      expect(s3ServiceOfHost("s3.eu-west-3.amazonaws.com")).toBe("aws");
      expect(s3ServiceOfHost("fra1.digitaloceanspaces.com")).toBe(
        "digitalocean",
      );
      expect(isAllowedS3Host("localhost")).toBe(false);
      expect(isAllowedS3Host("s3.eu-west-3.amazonaws.com.evil.com")).toBe(
        false,
      );
      expect(isAllowedS3Host("169.254.169.254")).toBe(false);
      expect(
        () => new TenantS3StorageClient({ ...target, host: "minio.local" }),
      ).toThrow(S3StorageError);
    });
  });
});
