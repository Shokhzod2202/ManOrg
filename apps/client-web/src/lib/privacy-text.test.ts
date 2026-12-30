import { describe, expect, it } from 'vitest';
import { PRIVACY } from './privacy-text';

describe('privacy policy', () => {
  it('says the same things in every language', () => {
    const shape = (l: keyof typeof PRIVACY) => PRIVACY[l].sections.map((s) => s.points.length);
    for (const l of ['ko', 'uz', 'ru'] as const) {
      expect(shape(l), l).toEqual(shape('en'));
      expect(PRIVACY[l].updated).toContain('{date}');
      expect(PRIVACY[l].contact).toContain('{contact}');
    }
  });
});
