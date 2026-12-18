import { describe, expect, it } from 'vitest';
import { firstName } from './speaker.service';

describe('firstName', () => {
  it('takes the first word of the name', () => {
    expect(firstName('Aziza Karimova')).toBe('Aziza');
    expect(firstName('  김민수 ')).toBe('김민수');
    expect(firstName('')).toBe('');
  });
});
