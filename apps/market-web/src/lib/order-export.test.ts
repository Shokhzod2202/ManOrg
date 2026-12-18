import { describe, expect, it } from 'vitest';
import { orderCsv, orderFileName, orderText, type ExportOrder } from './order-export';

const order: ExportOrder = {
  store: { name: 'Shohona Halal Mart', phone: '010-1234-5678', address: 'Ansan' },
  supplierName: 'Halal Baraka',
  number: 1,
  pickupOn: '2026-12-19',
  note: 'Morning please',
  supplierNote: null,
  total: 52000,
  lines: [
    {
      name: 'Beef kalbasa',
      barcode: '8801234567890',
      unit: 'box',
      unitsPerBox: 12,
      quantity: 2,
      price: 20000,
      supplierQuantity: 3,
      outOfStock: false,
      finalQuantity: 3,
      unitPrice: 16000,
      amount: 48000,
    },
    {
      name: 'Chicken "spicy"',
      barcode: null,
      unit: 'piece',
      unitsPerBox: 1,
      quantity: 4,
      price: null,
      supplierQuantity: null,
      outOfStock: false,
      finalQuantity: 4,
      unitPrice: 1000,
      amount: 4000,
    },
    {
      name: '=HYPERLINK("x")',
      barcode: null,
      unit: 'piece',
      unitsPerBox: 1,
      quantity: 1,
      price: null,
      supplierQuantity: null,
      outOfStock: true,
      finalQuantity: 0,
      unitPrice: null,
      amount: null,
    },
  ],
};

describe('order export', () => {
  it('copies the order as readable text', () => {
    const text = orderText(order);
    expect(text).toContain('Order #1 for Halal Baraka');
    expect(text).toContain('Shohona Halal Mart');
    expect(text).toContain('Ansan · 010-1234-5678');
    expect(text).toContain(
      '1. Beef kalbasa\n   Ordered 2 box (24 pcs) · ₩20,000\n   8801234567890\n   Coming: 3',
    );
    expect(text).toContain('2. Chicken "spicy"\n   Ordered 4 pcs');
    expect(text).toContain('Out of stock');
    expect(text).toContain('Total: ₩52,000');
    expect(text).toContain('Note: Morning please');
  });

  it('downloads a CSV that Excel opens with Korean and never runs a formula', () => {
    const csv = orderCsv(order);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const rows = csv.slice(1).trim().split('\r\n');
    expect(rows).toHaveLength(4);
    expect(rows[1]).toBe('1,"Beef kalbasa","8801234567890","box",2,24,3,"",16000,48000');
    expect(rows[2]).toBe('2,"Chicken ""spicy""",,"pcs",4,4,4,"",1000,4000');
    expect(rows[3]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(rows[3]).toContain(',0,"Yes",,');
  });

  it('names the file by order number and pickup date', () => {
    expect(orderFileName(order)).toBe('order-1-2026-12-19.csv');
  });
});
