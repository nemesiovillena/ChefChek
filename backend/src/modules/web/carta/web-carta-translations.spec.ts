import {
  mergeTranslations,
  missingTranslation,
  parseTranslationResponse,
  sanitizeTranslations,
  translationPrompt,
  withoutStaleDescriptions,
} from "./web-carta-translations";

describe("traducciones de la carta", () => {
  it("solo guarda idiomas activos y textos válidos", () => {
    const t = sanitizeTranslations(
      {
        en: {
          name: "  Croquettes ",
          description: "",
          labels: { Ración: "Portion", x: 3 },
        },
        de: { name: "Kroketten" },
        fr: "texto suelto",
        es: { name: "Croquetas" },
      },
      ["en", "fr"],
    );
    expect(t).toEqual({
      en: { name: "Croquettes", labels: { Ración: "Portion" } },
    });
  });

  it("detecta lo que falta: nombre, descripción o etiqueta", () => {
    const item = {
      key: "a",
      fields: { name: "Croquetas", description: "Caseras" },
      labels: ["Ración"],
    };
    const full = {
      en: {
        name: "Croquettes",
        description: "Homemade",
        labels: { Ración: "Portion" },
      },
    };
    expect(missingTranslation(item, full, ["en"])).toBe(false);
    expect(missingTranslation(item, full, ["en", "fr"])).toBe(true);
    expect(
      missingTranslation(
        item,
        { en: { name: "Croquettes", description: "Homemade" } },
        ["en"],
      ),
    ).toBe(true);
    expect(
      missingTranslation(
        { key: "b", fields: { name: "Agua", description: null } },
        { en: { name: "Water" } },
        ["en"],
      ),
    ).toBe(false);
  });

  it("lee la respuesta de la IA aunque venga entre ``` y descarta claves desconocidas", () => {
    const content =
      '```json\n{"a": {"en": {"name": "Croquettes"}}, "zzz": {"en": {"name": "X"}}}\n```';
    const map = parseTranslationResponse(content, ["a", "b"], ["en"]);
    expect([...map.keys()]).toEqual(["a"]);
    expect(map.get("a")).toEqual({ en: { name: "Croquettes" } });
  });

  it("sin sobrescribir conserva lo escrito a mano; sobrescribiendo lo sustituye", () => {
    const current = {
      en: { name: "Our croquettes", labels: { Ración: "Serving" } },
    };
    const incoming = {
      en: {
        name: "Croquettes",
        description: "Homemade",
        labels: { Ración: "Portion", Media: "Half" },
      },
    };
    expect(mergeTranslations(current, incoming, false)).toEqual({
      en: {
        name: "Our croquettes",
        description: "Homemade",
        labels: { Ración: "Serving", Media: "Half" },
      },
    });
    expect(mergeTranslations(current, incoming, true).en.name).toBe(
      "Croquettes",
    );
  });

  it("el prompt incluye los idiomas y solo los campos que existen", () => {
    const { system, user } = translationPrompt(
      [{ key: "a", fields: { name: "Agua", description: " " } }],
      "es",
      ["en"],
    );
    expect(system).toContain('"en" (inglés)');
    expect(JSON.parse(user)).toEqual([{ key: "a", name: "Agua" }]);
  });

  it("con campos propios solo guarda esos y limpia los HTML", () => {
    const fields = {
      name: { max: 20 },
      html: {
        max: 100,
        clean: (v: string) => v.replace(/<script>.*<\/script>/, ""),
      },
    };
    const t = sanitizeTranslations(
      {
        en: {
          name: "Tasting menu",
          html: "<p>Hi</p><script>x</script>",
          description: "no",
        },
      },
      ["en"],
      fields,
    );
    expect(t).toEqual({ en: { name: "Tasting menu", html: "<p>Hi</p>" } });
  });
});

describe("withoutStaleDescriptions", () => {
  const stored = {
    en: { name: "Croquette", description: "Homemade ham croquettes" },
  };

  it("quita la descripción traducida que no se ha tocado al cambiar el original", () => {
    const incoming = {
      en: { name: "Croquette", description: "Homemade ham croquettes" },
    };
    expect(withoutStaleDescriptions(incoming, stored)).toEqual({
      en: { name: "Croquette" },
    });
  });

  it("conserva la descripción traducida si se ha editado en el mismo guardado", () => {
    const incoming = {
      en: { name: "Croquette", description: "Ham croquettes, made in house" },
    };
    expect(withoutStaleDescriptions(incoming, stored)).toEqual(incoming);
  });

  it("no toca los idiomas sin descripción traducida", () => {
    const incoming = { fr: { name: "Croquette" } };
    expect(withoutStaleDescriptions(incoming, stored)).toEqual(incoming);
  });

  it("descarta el idioma si solo tenía la descripción obsoleta", () => {
    const incoming = { en: { description: "Homemade ham croquettes" } };
    expect(withoutStaleDescriptions(incoming, stored)).toEqual({});
  });
});

describe("parseTranslationResponse con lista de la IA", () => {
  it("lee una lista donde cada elemento lleva su key", () => {
    const content = JSON.stringify([
      {
        key: "dish-1",
        en: { description: "Homemade ham croquette", labels: {} },
      },
    ]);
    const r = parseTranslationResponse(content, ["dish-1"], ["en"], {
      description: { max: 1200 },
    });
    expect(r.get("dish-1")).toEqual({
      en: { description: "Homemade ham croquette" },
    });
  });

  it("sigue leyendo el objeto indexado por clave", () => {
    const content = JSON.stringify({
      "dish-1": { en: { description: "Ham croquette" } },
    });
    const r = parseTranslationResponse(content, ["dish-1"], ["en"], {
      description: { max: 1200 },
    });
    expect(r.get("dish-1")).toEqual({ en: { description: "Ham croquette" } });
  });
});
