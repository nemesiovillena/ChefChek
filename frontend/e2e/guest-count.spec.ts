import { expect, test } from '@playwright/test';
import { splitGuestCount, totalGuests } from '../src/lib/guest-count';

const TOTALS: [string | null, number][] = [
  ['24', 24],
  ['28 menús y 5 niños', 33],
  ['16 adultos y2 niños', 18],
  ['12 adul y 2 nenes', 14],
  ['34 y un niño', 35],
  ['7+ 2 niños y un vegetariano', 9],
  ['10 adultos y una trona', 10],
  ['14 0 15 y 1 niño', 15],
  ['12+4', 16],
  ['30-35', 30],
  ['24 (5 niños)', 24],
  ['24, 5 de ellos niños', 24],
  [null, 0],
];

for (const [text, total] of TOTALS) {
  test(`comensales de «${text}»: ${total}`, () => {
    expect(totalGuests(text)).toBe(total);
  });
}

test('separa la cifra del texto que la acompaña', () => {
  expect(splitGuestCount('28 menús y 5 niños')).toEqual({ figure: '28', detail: 'menús y 5 niños' });
  expect(splitGuestCount('30-35')).toEqual({ figure: '30-35', detail: '' });
  expect(splitGuestCount('unos 20')).toEqual({ figure: '', detail: 'unos 20' });
});
