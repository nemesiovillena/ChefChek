/**
 * Separa la cifra inicial del texto libre de comensales para poder destacarla:
 * «28 menús y 5 niños» → 28 + «menús y 5 niños»; «30-35» es una sola cifra.
 */
export function splitGuestCount(value: string | null | undefined): { figure: string; detail: string } {
  const text = value?.trim() ?? '';
  const figure = text.match(/^\d+(?:\s*[-–/+]\s*\d+)*/)?.[0] ?? '';
  return { figure, detail: text.slice(figure.length).trim() };
}

const NUMBER_WORDS: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 };
const EXTRA_GUESTS = /\+\s*(\d+)|((?<!\d)\d+|(?<!\p{L})(?:una?|uno|dos|tres|cuatro|cinco))\s*(?:niñ|nen|bebé|bebe|peque)/giu;

/**
 * Total de comensales del texto libre: la cifra inicial más los niños y lo
 * sumado con «+». En un rango («30-35») cuenta el primer número. Lo que no
 * suma personas («una trona», «un vegetariano») y lo que ya va incluido
 * («24 (5 niños)», «24, 5 de ellos niños») no se añade.
 */
export function totalGuests(value: string | null | undefined): number {
  const text = (value ?? '').normalize('NFC').trim();
  const first = text.match(/^\d+/)?.[0];
  if (!first) return 0;
  const rest = text.slice(first.length).replace(/\([^)]*\)?/g, '');
  return [...rest.matchAll(EXTRA_GUESTS)].reduce((sum, [, added, children]) => {
    const amount = added ?? children.toLowerCase();
    return sum + (NUMBER_WORDS[amount] ?? Number(amount));
  }, Number(first));
}
