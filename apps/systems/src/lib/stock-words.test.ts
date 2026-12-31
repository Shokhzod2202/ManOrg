import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@manorg/app-native', async () => {
  const i18n = await import('../../../../packages/app-native/src/i18n');
  return { ...i18n, dayMonth: (d: string) => d, grouped: (n: number) => String(n) };
});
vi.mock('./days', () => ({ dayText: (d: string) => d }));

import { setLocale } from '../../../../packages/app-native/src/i18n';
import type { StatusItem } from '../shared';
import { daysLeftLabel, inStockLine, paceLine } from './stock-words';

const item = (over: Partial<StatusItem>) =>
  ({ state: 'ok', perDay: 2, daysLeft: 4, ...over }) as StatusItem;

describe('stock words', () => {
  beforeEach(() => setLocale('en'));

  it('says how fast an item goes and how long it lasts', () => {
    expect(paceLine(item({}), 28)).toBe('sells 2 a day · about 4 days left');
    expect(paceLine(item({ daysLeft: 1 }), 28)).toBe('sells 2 a day · about 1 day left');
    expect(paceLine(item({ state: 'out', daysLeft: 0 }), 28)).toBe('sells 2 a day');
    expect(paceLine(item({ state: 'not_selling', perDay: 0 }), 28)).toBe('not sold in 28 days');
    expect(paceLine(item({ perDay: 0, daysLeft: null }), 28)).toBeNull();
    expect(paceLine(undefined, 28)).toBeNull();
  });

  it('says how long a batch still has', () => {
    expect(daysLeftLabel(-2)).toBe('Expired · -2');
    expect(daysLeftLabel(0)).toBe('Today');
    expect(daysLeftLabel(3)).toBe('3 days left');
  });

  it('counts items and units with the right word', () => {
    expect(inStockLine(1, 1)).toBe('1 item in stock, 1 unit');
    expect(inStockLine(5, 66)).toBe('5 items in stock, 66 units');
  });
});
