import {
  mergeTranslations,
  missingTranslation,
  parseTranslationResponse,
  sanitizeTranslations,
  translationPrompt,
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
