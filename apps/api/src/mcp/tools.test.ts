import { describe, expect, it } from 'vitest';
import { describeTool, seoulDay, TOOLS, visibleTools } from './tools';

describe('MCP tools (decided 2026-12-08)', () => {
  it('has no delete tool, and no tool calls DELETE', () => {
    expect(TOOLS.filter((t) => /delete|remove/i.test(t.name))).toEqual([]);
    for (const t of TOOLS) {
      const sample = t.input.safeParse({});
      if (sample.success) expect(t.call(sample.data).method).not.toBe('DELETE');
    }
  });

  it('read connections see no write tool', () => {
    for (const type of ['provider', 'contractor', 'distributor'] as const) {
      expect(visibleTools('read', [], type).filter((t) => t.write)).toEqual([]);
      expect(visibleTools('write', [], type).some((t) => t.write)).toBe(true);
    }
  });

  it('areas narrow the tools; whoami is always there', () => {
    const names = visibleTools('write', ['inventory'], 'contractor').map((t) => t.name);
    expect(names).toContain('whoami');
    expect(names).toContain('receive_stock');
    expect(names).toContain('count_stock');
    expect(names).not.toContain('list_products');
    expect(names).not.toContain('place_order');
  });

  it('every tool describes itself with a JSON Schema object and hints', () => {
    for (const t of TOOLS) {
      const d = describeTool(t);
      expect(d.inputSchema.type).toBe('object');
      expect(d.description.length).toBeGreaterThan(20);
      expect(d.annotations.destructiveHint).toBe(false);
      expect(d.annotations.readOnlyHint).toBe(!t.write);
    }
  });

  it('write tools that change a record send its version as If-Match', () => {
    const update = TOOLS.find((t) => t.name === 'update_product')!;
    const call = update.call(
      update.input.parse({ product_id: '11111111-2222-4333-8444-555555555555', version: 3 }),
    );
    expect(call).toMatchObject({ method: 'PATCH', ifMatch: 3 });
  });

  it('count_stock sets an absolute count through the stock count endpoint', () => {
    const count = TOOLS.find((t) => t.name === 'count_stock')!;
    const id = '11111111-2222-4333-8444-555555555555';
    expect(
      count.call(count.input.parse({ lines: [{ product_id: id, counted: 4 }], note: 'Aisle 1' })),
    ).toEqual({
      method: 'POST',
      path: '/market/stock/count',
      body: { note: 'Aisle 1', lines: [{ productId: id, counted: 4 }] },
    });
    expect(
      count.call(
        count.input.parse({ lines: [{ product_id: id, counted: 4, expires_on: '2027-04-01' }] }),
      ),
    ).toEqual({
      method: 'POST',
      path: '/market/stock/count',
      body: { lines: [{ productId: id, counted: 4, expiresOn: '2027-04-01' }] },
    });
    expect(
      count.call(count.input.parse({ lines: [{ product_id: id, counted: 0, expires_on: null }] })),
    ).toEqual({
      method: 'POST',
      path: '/market/stock/count',
      body: { lines: [{ productId: id, counted: 0, expiresOn: null }] },
    });
    expect(count.write).toBe(true);
    expect(count.scope).toBe('inventory');
    expect(count.description).toContain('soonest-expiring');
    expect(count.description).toContain('whole amount on hand');
  });

  it('dates are Seoul days', () => {
    // 2026-12-07 20:00 UTC is already 2026-12-08 in Seoul.
    expect(seoulDay(0, Date.UTC(2026, 11, 7, 20))).toBe('2026-12-08');
  });
});
