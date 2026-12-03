import { describe, expect, it } from 'vitest';
import { deliveryPost, matchProducts, parseCommand, parseOrder } from './group-text';
import { readOrderByRules, readOrderWithAi } from './order-reader';

describe('group commands (decided 2026-12-03)', () => {
  it('reads commands for this bot only, keeping the lines after them', () => {
    expect(parseCommand('/order\nBaguette 20', 'haydar_bot')).toEqual({
      name: 'order',
      body: 'Baguette 20',
    });
    expect(parseCommand('/order@Haydar_Bot 12-24 Baguette 2', 'haydar_bot')).toEqual({
      name: 'order',
      body: '12-24 Baguette 2',
    });
    expect(parseCommand('/order@other_bot Baguette 2', 'haydar_bot')).toBeNull();
    expect(parseCommand('Baguette 2', 'haydar_bot')).toBeNull();
    expect(parseCommand('/connect ABC', 'haydar_bot')).toEqual({ name: 'connect', body: 'ABC' });
  });

  it('reads quantities at the end or the start of each line, and an optional first date', () => {
    expect(parseOrder('Baguette 20\nCroissant x 10, 3 Muffin; Rye bread: 4', '2026-12-03')).toEqual(
      {
        date: null,
        lines: [
          { text: 'Baguette', quantity: 20 },
          { text: 'Croissant', quantity: 10 },
          { text: 'Muffin', quantity: 3 },
          { text: 'Rye bread', quantity: 4 },
        ],
        unreadable: [],
      },
    );
    expect(parseOrder('2026-12-24\nBaguette 2', '2026-12-03').date).toBe('2026-12-24');
    expect(parseOrder('tomorrow Baguette 2', '2026-12-03')).toMatchObject({
      date: '2026-12-04',
      lines: [{ text: 'Baguette', quantity: 2 }],
    });
    expect(parseOrder('ertaga\nNon 5', '2026-12-31').date).toBe('2027-01-01');
    // Month first; a day already past means next year.
    expect(parseOrder('01-05 Non 5', '2026-12-31').date).toBe('2027-01-05');
    expect(parseOrder('Baguette\n12', '2026-12-03').unreadable).toEqual(['Baguette', '12']);
    expect(parseOrder('2026-02-30 Non 1', '2026-01-01').date).toBeNull();
  });

  it('matches exact names first, then one product that contains the words', () => {
    const catalog = [
      { id: '1', name: 'Baguette' },
      { id: '2', name: 'Croissant' },
      { id: '3', name: 'Chocolate croissant' },
      { id: '4', name: 'Rye bread' },
    ];
    const r = matchProducts(
      [
        { text: 'baguette', quantity: 2 },
        { text: 'croissant', quantity: 3 },
        { text: 'RYE', quantity: 1 },
        { text: 'Baguette', quantity: 1 },
        { text: 'bread', quantity: 1 },
        { text: 'cake', quantity: 1 },
        { text: 'choc', quantity: 1 },
      ],
      catalog,
    );
    expect(r.lines).toEqual([
      { productId: '1', name: 'Baguette', quantity: 3 },
      { productId: '2', name: 'Croissant', quantity: 3 },
      { productId: '4', name: 'Rye bread', quantity: 2 },
      { productId: '3', name: 'Chocolate croissant', quantity: 1 },
    ]);
    expect(r.unknown).toEqual(['cake']);
    expect(r.ambiguous).toEqual([]);
    const two = matchProducts([{ text: 'roiss', quantity: 1 }], catalog);
    expect(two.ambiguous).toEqual([
      { text: 'roiss', options: ['Croissant', 'Chocolate croissant'] },
    ]);
  });

  it('writes delivery posts with the differences, in the group’s language', () => {
    const d = {
      contractor: { name: 'Cafe <One>' },
      deliveryDate: '2026-12-04',
      lines: [
        line('a', 'Baguette', 20, 18),
        line('b', 'Croissant', 10, 10),
        { ...line('c', 'Muffin', 0, 3), isUnordered: true },
      ],
      pendingChange: null,
    };
    const text = deliveryPost('delivery.completed', d, 'en');
    expect(text).toContain('🚚 <b>Delivery completed</b>');
    expect(text).toContain('<b>Cafe &lt;One&gt;</b> · 2026-12-04');
    expect(text).toContain('• Baguette: <b>18</b> of 20 ordered (−2)');
    expect(text).toContain('• Croissant: <b>10</b>');
    expect(text).toContain('• Muffin: <b>3</b> (not ordered)');
    expect(text).toContain('Total: 31 delivered, 30 ordered');
    expect(deliveryPost('delivery.completed', d, 'ko')).toContain('배송 완료');

    const asked = deliveryPost(
      'delivery.change_requested',
      {
        ...d,
        pendingChange: {
          lines: [{ productId: 'a', deliveredQuantity: 15 }],
          requestedBy: 'contractor',
          reason: 'Five were burnt',
        },
      },
      'en',
    );
    expect(asked).toContain('Asked by the contractor');
    expect(asked).toContain('• Baguette: 18 → <b>15</b>');
    expect(asked).toContain('Reason: Five were burnt');
  });
});

function line(productId: string, productName: string, ordered: number, delivered: number) {
  return {
    productId,
    productName,
    orderedQuantity: ordered,
    deliveredQuantity: delivered,
    difference: delivered - ordered,
    isUnordered: false,
  };
}

describe('orders written as usual, without /order (decided 2026-12-03)', () => {
  const catalog = [
    { id: 'n1', name: 'Non 1kg' },
    { id: 'n9', name: 'Non 900g' },
    { id: 'bx', name: 'Buxanka' },
    { id: 'ms', name: 'Mol somsa' },
    { id: 'pz', name: 'Pitsa' },
  ];
  const message = [
    'Vaalaykum assalom va rahmatullohu va barokotuh.',
    '',
    'Non 1kg - 50',
    'Non 900g-50',
    'Buxanka 8',
    'Mol somsa 30',
    'Pitsa-0',
    'Hot dog - 0',
  ].join('\n');

  it('reads plain lines without the model: sizes in names stay names, zeros are skipped', () => {
    const read = readOrderByRules(message, catalog, '2026-12-03');
    expect(read).toMatchObject({ isOrder: true, by: 'rules', notFound: [] });
    expect(read.lines).toEqual([
      { productId: 'n1', name: 'Non 1kg', quantity: 50 },
      { productId: 'n9', name: 'Non 900g', quantity: 50 },
      { productId: 'bx', name: 'Buxanka', quantity: 8 },
      { productId: 'ms', name: 'Mol somsa', quantity: 30 },
    ]);
    expect(
      readOrderByRules('Assalomu alaykum, soat 7 da kelaman', catalog, '2026-12-03'),
    ).toMatchObject({ isOrder: false, lines: [] });
  });

  it('takes the model’s answer only for catalogue products, adding repeats, ignoring past dates', async () => {
    const llm = {
      id: 'fake',
      complete: async () => ({
        content: [
          {
            type: 'tool_use' as const,
            id: 't1',
            name: 'record_order',
            input: {
              is_order: true,
              delivery_date: '2026-12-01',
              lines: [
                { product: 1, quantity: 50, written: 'Non 1kg - 50' },
                { product: 3, quantity: 36, written: 'Buxanka 3 ta (12 talik)' },
                { product: 3, quantity: 4, written: 'yana 4 buxanka' },
                { product: 5, quantity: 0, written: 'Pitsa-0' },
                { product: 99, quantity: 3, written: '?' },
              ],
              not_found: ['Hot dog'],
              note: ' Ertalab 7 gacha olib keling ',
            },
          },
        ],
        stopReason: 'tool_use' as const,
        usage: { inputTokens: 1, outputTokens: 1 },
        from: 'fake',
      }),
    };
    const read = await readOrderWithAi(llm, message, catalog, '2026-12-03', '2026-12-04');
    expect(read).toEqual({
      isOrder: true,
      date: null,
      lines: [
        { productId: 'n1', name: 'Non 1kg', quantity: 50 },
        { productId: 'bx', name: 'Buxanka', quantity: 40 },
      ],
      notFound: ['Hot dog'],
      note: 'Ertalab 7 gacha olib keling',
      by: 'ai',
    });
  });
});
