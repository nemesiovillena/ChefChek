/**
 * Descripciones de platos generadas con IA para la carta web. Funciones puras:
 * el prompt y la comprobación de la respuesta. La IA solo redacta con los
 * ingredientes de la ficha técnica; aquí se rechaza lo que se sale de ella.
 */

export const DESCRIPTION_TONES = ["cercano", "elegante", "informal"] as const;
export type DescriptionTone = (typeof DESCRIPTION_TONES)[number];
export const DEFAULT_DESCRIPTION_TONE: DescriptionTone = "cercano";

const TONE_LABEL: Record<DescriptionTone, string> = {
  cercano: "cercano y acogedor",
  elegante: "elegante y cuidado",
  informal: "informal y desenfadado",
};

/** Longitud máxima de la propuesta: cabe en una tarjeta de carta. */
export const MAX_DESCRIPTION_LENGTH = 300;

/**
 * Términos de alérgeno (los 14 de la UE, en las formas que aparecen en una
 * carta). Si la descripción los nombra y ningún ingrediente de la ficha los
 * contiene, la propuesta se rechaza: el texto no puede añadir un alérgeno.
 */
const ALLERGEN_TERMS = [
  "gluten",
  "trigo",
  "harina",
  "cebada",
  "centeno",
  "avena",
  "crustaceo",
  "gamba",
  "langostino",
  "cangrejo",
  "bogavante",
  "huevo",
  "pescado",
  "atun",
  "bacalao",
  "salmon",
  "merluza",
  "anchoa",
  "cacahuete",
  "cacahuetes",
  "soja",
  "leche",
  "nata",
  "mantequilla",
  "queso",
  "yogur",
  "almendra",
  "avellana",
  "nuez",
  "pistacho",
  "anacardo",
  "sesamo",
  "mostaza",
  "apio",
  "altramuz",
  "molusco",
  "mejillon",
  "calamar",
  "pulpo",
  "sulfito",
];

/** Minúsculas, sin acentos: para comparar nombres de ingredientes con el texto. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function descriptionPrompt(input: {
  dishName: string;
  sectionName: string | null;
  ingredients: string[];
  tone: DescriptionTone;
}): { system: string; user: string } {
  const system = [
    "Eres redactor de la carta de un restaurante.",
    `Escribe una descripción corta (una o dos frases, máximo ${MAX_DESCRIPTION_LENGTH} caracteres) que apetezca leer.`,
    "Usa SOLO los ingredientes de la lista que se te da. No añadas ingredientes, alérgenos, origen, cifras ni premios.",
    `Tono: ${TONE_LABEL[input.tone]}.`,
    "Responde solo con el texto de la descripción, en español, sin comillas ni HTML.",
  ].join("\n");
  const user = [
    `Plato: ${input.dishName}`,
    input.sectionName ? `Sección: ${input.sectionName}` : null,
    `Ingredientes: ${input.ingredients.join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user };
}

/** Resultado plano: `description` si se acepta, `reason` si se rechaza. */
export interface DescriptionCheck {
  description: string | null;
  reason: string | null;
}

/**
 * Limpia la respuesta y la acepta o la rechaza. Rechaza: vacía o demasiado
 * larga, con HTML, o que nombra un alérgeno que ningún ingrediente de la ficha
 * contiene.
 */
export function checkDescription(
  raw: string,
  ingredients: string[],
): DescriptionCheck {
  const description = raw
    .trim()
    .replace(/^["'«“”]+|["'»“”]+$/g, "")
    .trim();
  if (!description) {
    return { description: null, reason: "La IA no ha devuelto texto." };
  }
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return {
      description: null,
      reason: `Demasiado larga (${description.length} caracteres).`,
    };
  }
  if (/[<>]/.test(description)) {
    return { description: null, reason: "Contiene HTML." };
  }
  const text = normalizeText(description);
  const listed = normalizeText(ingredients.join(" | "));
  const invented = ALLERGEN_TERMS.filter(
    (term) => new RegExp(`\\b${term}`).test(text) && !listed.includes(term),
  );
  if (invented.length > 0) {
    return {
      description: null,
      reason: `Nombra ${invented.join(", ")} sin que esté en la ficha.`,
    };
  }
  return { description, reason: null };
}
