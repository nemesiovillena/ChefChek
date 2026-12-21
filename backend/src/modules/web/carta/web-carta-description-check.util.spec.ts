import {
  MAX_DESCRIPTION_LENGTH,
  checkDescription,
  descriptionPrompt,
} from "./web-carta-description-check.util";

describe("descriptionPrompt", () => {
  it("incluye solo los ingredientes recibidos y el tono elegido", () => {
    const { system, user } = descriptionPrompt({
      dishName: "Croqueta de jamón",
      sectionName: "Aperitivos",
      ingredients: ["Jamón ibérico", "Bechamel"],
      tone: "elegante",
    });
    expect(system).toContain("elegante y cuidado");
    expect(system).toContain("SOLO los ingredientes");
    expect(user).toContain("Ingredientes: Jamón ibérico, Bechamel");
    expect(user).toContain("Sección: Aperitivos");
  });

  it("omite la sección si no existe", () => {
    const { user } = descriptionPrompt({
      dishName: "Agua",
      sectionName: null,
      ingredients: ["Agua"],
      tone: "cercano",
    });
    expect(user).not.toContain("Sección");
  });
});

describe("checkDescription", () => {
  it("acepta un texto correcto y quita las comillas que añade la IA", () => {
    const r = checkDescription('"Croqueta cremosa de jamón ibérico."', [
      "Jamón ibérico",
      "Bechamel",
    ]);
    expect(r).toEqual({
      description: "Croqueta cremosa de jamón ibérico.",
      reason: null,
    });
  });

  it("rechaza un texto vacío", () => {
    expect(checkDescription("   ", ["Jamón"]).description).toBeNull();
  });

  it("rechaza un texto demasiado largo", () => {
    const r = checkDescription("a".repeat(MAX_DESCRIPTION_LENGTH + 1), [
      "Jamón",
    ]);
    expect(r.description).toBeNull();
  });

  it("rechaza HTML", () => {
    const r = checkDescription("Croqueta <b>crujiente</b>", ["Jamón"]);
    expect(r).toEqual({ description: null, reason: "Contiene HTML." });
  });

  it("rechaza un alérgeno que nombra el texto y que no está en la ficha", () => {
    const r = checkDescription("Cremosa, con queso curado.", [
      "Jamón",
      "Bechamel",
    ]);
    expect(r.description).toBeNull();
    expect(r.reason).toContain("queso");
  });

  it("acepta un alérgeno si un ingrediente de la ficha lo contiene", () => {
    const r = checkDescription("Con queso curado y miel.", [
      "Queso manchego",
      "Miel",
    ]);
    expect(r.reason).toBeNull();
  });

  it("compara sin acentos: «atún» en el texto y «Atun» en la ficha", () => {
    const r = checkDescription("Tartar de atún rojo.", ["Atún rojo"]);
    expect(r.reason).toBeNull();
  });
});
