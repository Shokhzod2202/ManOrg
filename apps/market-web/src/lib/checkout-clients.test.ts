import { describe, expect, it } from 'vitest';
import { findClients, initials } from './checkout-clients';

const clients = [
  { name: 'Aziz Karimov', phone: '+821012345678' },
  { name: '김민지', phone: null },
];
const names = (q: string) => findClients(clients, q).map((c) => c.name);

describe('the clients list', () => {
  it('finds by part of a name or a number typed the Korean way', () => {
    expect(names('')).toHaveLength(2);
    expect(names('karim')).toEqual(['Aziz Karimov']);
    expect(names('010-1234')).toEqual(['Aziz Karimov']);
    expect(names('민지')).toEqual(['김민지']);
    expect(names('9999')).toEqual([]);
  });
  it('has letters for a round picture', () => {
    expect(initials('Aziz Karimov')).toBe('AK');
    expect(initials('  ')).toBe('?');
  });
});
