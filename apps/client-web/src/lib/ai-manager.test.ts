import { describe, expect, it } from 'vitest';
import { contactsOf, readSaid } from './ai-manager';

describe('what a shopper typed to the AI manager', () => {
  it('knows a greeting in each language', () => {
    for (const q of ['Hi', 'salom!', 'Здравствуйте', '안녕하세요', 'Assalomu  alaykum'])
      expect(readSaid(q), q).toEqual({ kind: 'hello' });
  });
  it('knows a barcode, however it is spaced, from an amount', () => {
    expect(readSaid('8801 0073-25224')).toEqual({ kind: 'code', code: '8801007325224' });
    expect(readSaid('500')).toEqual({ kind: 'ask', q: '500' });
  });
  it('shows the sales only when that is the whole question', () => {
    for (const q of ['What is on sale?', 'Какие есть скидки?', 'chegirma bormi', '할인 상품'])
      expect(readSaid(q), q).toEqual({ kind: 'sale' });
    expect(readSaid('rice on sale')).toEqual({ kind: 'ask', q: 'rice on sale' });
  });
  it('sends everything else on as it was written', () => {
    expect(readSaid('  Where is   the rice? ')).toEqual({ kind: 'ask', q: 'Where is the rice?' });
  });
});

describe('how a shopper reaches the store', () => {
  const store = { id: 's', name: 'Example Mart', address: null };
  it('makes links from what the store gave', () => {
    expect(contactsOf({ ...store, phone: '031-000-0000', telegram: 'example_mart' })).toEqual({
      phone: { text: '031-000-0000', href: 'tel:0310000000' },
      telegram: { text: '@example_mart', href: 'https://t.me/example_mart' },
    });
  });
  it('leaves out what it did not give', () => {
    expect(contactsOf({ ...store, phone: ' - ', telegram: null })).toEqual({
      phone: null,
      telegram: null,
    });
  });
});
