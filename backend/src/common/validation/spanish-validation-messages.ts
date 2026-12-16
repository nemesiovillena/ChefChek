import type { ValidationError } from "class-validator";

/**
 * Traduce los errores de class-validator a español para que la app no muestre
 * «price must be a number». Un DTO que ya trae su propio mensaje lo conserva:
 * los mensajes por defecto de class-validator empiezan por el nombre del campo
 * (o por «property», «each value in»), y solo esos se traducen.
 */
type Translator = (field: string, args: unknown[]) => string;

const RULES: Record<string, Translator> = {
  isNotEmpty: (f) => `${f} es obligatorio`,
  isDefined: (f) => `${f} es obligatorio`,
  isString: (f) => `${f} debe ser un texto`,
  isNumber: (f) => `${f} debe ser un número`,
  isInt: (f) => `${f} debe ser un número entero`,
  isPositive: (f) => `${f} debe ser mayor que 0`,
  min: (f, [n]) => `${f} no puede ser menor que ${String(n)}`,
  max: (f, [n]) => `${f} no puede ser mayor que ${String(n)}`,
  minLength: (f, [n]) => `${f} debe tener al menos ${String(n)} caracteres`,
  maxLength: (f, [n]) => `${f} no puede tener más de ${String(n)} caracteres`,
  isLength: (f, [a, b]) =>
    `${f} debe tener entre ${String(a)} y ${String(b)} caracteres`,
  isBoolean: (f) => `${f} debe ser sí o no`,
  isArray: (f) => `${f} debe ser una lista`,
  arrayNotEmpty: (f) => `${f} no puede estar vacío`,
  arrayMinSize: (f, [n]) => `${f} debe tener al menos ${String(n)} elementos`,
  arrayMaxSize: (f, [n]) => `${f} no puede tener más de ${String(n)} elementos`,
  isIn: (f) => `${f} tiene un valor no admitido`,
  isEnum: (f) => `${f} tiene un valor no admitido`,
  isDate: (f) => `${f} debe ser una fecha`,
  isDateString: (f) => `${f} debe ser una fecha válida`,
  isEmail: (f) => `${f} debe ser un correo electrónico válido`,
  isUrl: (f) => `${f} debe ser una dirección web válida`,
  isFqdn: (f) => `${f} debe ser un dominio válido`,
  isUuid: (f) => `${f} no es un identificador válido`,
  isHexColor: (f) => `${f} debe ser un color válido`,
  isObject: (f) => `${f} tiene un formato no válido`,
  matches: (f) => `${f} tiene un formato no válido`,
  nestedValidation: (f) => `${f} tiene un formato no válido`,
  whitelistValidation: (f) => `${f} no se admite aquí`,
};

function isDefaultEnglish(message: string, property: string): boolean {
  return (
    message.startsWith(`${property} `) ||
    message.startsWith("property ") ||
    message.startsWith("each value in ") ||
    message.startsWith("nested property ")
  );
}

function translate(
  rule: string,
  message: string,
  field: string,
  property: string,
  args: unknown[],
): string {
  if (!isDefaultEnglish(message, property)) {
    return message;
  }
  const t = RULES[rule] ?? RULES[rule.toLowerCase()];
  return t ? t(field, args) : `${field} no es válido`;
}

/** Aplana los errores (también los anidados) en mensajes en español, uno por regla. */
export function toSpanishMessages(
  errors: ValidationError[],
  parent = "",
): string[] {
  const out: string[] = [];
  for (const e of errors) {
    const path = parent ? `${parent}.${e.property}` : e.property;
    const field = `«${path}»`;
    for (const [rule, message] of Object.entries(e.constraints ?? {})) {
      out.push(
        translate(
          rule,
          message,
          field,
          e.property,
          constraintArgs(e, rule) ?? [],
        ),
      );
    }
    if (e.children?.length) {
      out.push(...toSpanishMessages(e.children, path));
    }
  }
  return out;
}

/**
 * class-validator no expone los parámetros de la regla en el error; se sacan
 * del mensaje por defecto (p. ej. «must not be less than 0»).
 */
function constraintArgs(
  e: ValidationError,
  rule: string,
): unknown[] | undefined {
  const msg = e.constraints?.[rule] ?? "";
  const nums = msg.match(/-?\d+(\.\d+)?/g);
  if (!nums) {
    return undefined;
  }
  return nums.map(Number);
}
