import { describe, expect, it } from 'vitest';
import { arrivalFrom, handoffHash, tokenUser } from './handoff';

/** Decided 2026-12-29 (issue 140): opening one app from the other, signed in. */
const a = { userId: '11111111-2222-4333-8444-555555555555', code: 'Ab_-'.repeat(11) };
const OURS = ['https://haydar.store', 'https://bakery.haydar.store'];

describe('the one-time code in the address', () => {
  it('is read when the page was opened from one of our apps', () => {
    for (const from of ['https://haydar.store/', 'https://bakery.haydar.store/app?x=1'])
      expect(arrivalFrom(handoffHash(a), from, OURS)).toEqual(a);
  });

  it('is ignored from another site, or when the browser does not say', () => {
    for (const from of ['', 'https://haydar.store.evil.test/', 'https://t.me/', 'nonsense'])
      expect(arrivalFrom(handoffHash(a), from, OURS)).toBeNull();
  });

  it('is read inside the Haydar Systems phone app, which sends no address', () => {
    expect(arrivalFrom(handoffHash(a), '', OURS, true)).toEqual(a);
    expect(arrivalFrom('#pay', '', OURS, true)).toBeNull();
  });

  it('is nothing for any other address', () => {
    for (const hash of ['', '#pay', '#signin=', '#signin=x.y', '#tgWebAppData=abc'])
      expect(arrivalFrom(hash, OURS[0]!, OURS)).toBeNull();
  });
});

describe('whose token this is', () => {
  it('reads the person, or null for anything else', () => {
    const token = `h.${btoa(JSON.stringify({ sub: a.userId }))}.s`;
    expect(tokenUser(token)).toBe(a.userId);
    for (const t of [null, '', 'x', 'a.b.c']) expect(tokenUser(t)).toBeNull();
  });
});
