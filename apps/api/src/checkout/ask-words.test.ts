import { describe, expect, it } from 'vitest';
import { askScore, askWords } from './ask-words';

const best = (q: string, names: string[]) => {
  const words = askWords(q);
  return names.filter((n) => askScore(words, n) === 1);
};
const NAMES = [
  'Basmati rice 5 kg',
  'Sunflower oil 1 L',
  'Flour Premium 2 kg',
  '코카콜라 500ml',
  "Mol go'shti 1 kg",
  'Vanilla ice cream',
];

describe('questions to the store', () => {
  it('leaves out filler words in the four languages', () => {
    expect(best('Do you have basmati rice?', NAMES)).toEqual(['Basmati rice 5 kg']);
    expect(best('Есть ли у вас рис?', NAMES)).toEqual(['Basmati rice 5 kg']);
    expect(best('Guruch bormi?', NAMES)).toEqual(['Basmati rice 5 kg']);
    expect(best('쌀 있어요?', NAMES)).toEqual(['Basmati rice 5 kg']);
  });
  it('a short word must be a whole word', () => {
    expect(best('un', NAMES)).toEqual(['Flour Premium 2 kg']);
  });
  it('keeps two-word names together', () => {
    expect(best('mol go‘shti', NAMES)).toEqual(["Mol go'shti 1 kg"]);
    expect(best('мороженое', NAMES)).toEqual(['Vanilla ice cream']);
  });
  it('finds nothing for only filler words', () => {
    expect(askWords('do you have?')).toEqual([]);
    expect(best('do you have?', NAMES)).toEqual([]);
  });
});
