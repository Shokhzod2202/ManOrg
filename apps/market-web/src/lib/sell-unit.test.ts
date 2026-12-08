import { describe, expect, it } from 'vitest';
import { orderUnit, shownIn, startUnit, stepped, switchedItems, toItems } from './sell-unit';

describe('ordering by the box or the item (decided 2026-12-08, owner)', () => {
  it('follows the seller only when the product has a box size', () => {
    expect(orderUnit(10, undefined)).toBe('box');
    expect(orderUnit(10, 'both')).toBe('both');
    expect(orderUnit(null, 'box')).toBe('item');
  });

  it('starts in boxes, unless only items are sold or the saved amount is not whole boxes', () => {
    expect(startUnit('box', 10)).toBe('box');
    expect(startUnit('item', 10)).toBe('item');
    expect(startUnit('both', 10, 20)).toBe('box');
    expect(startUnit('both', 10, 15)).toBe('item');
  });

  it('counts boxes as items, and shows items as boxes', () => {
    expect(toItems(2, 'box', 10)).toBe(20);
    expect(toItems(7, 'item', 10)).toBe(7);
    expect(shownIn(20, 'box', 10)).toBe(2);
    expect(shownIn(15, 'box', 10)).toBe(1.5);
  });

  it('switching to boxes rounds up; + and − move a whole box', () => {
    expect(switchedItems(15, 'box', 10)).toBe(20);
    expect(switchedItems(15, 'item', 10)).toBe(15);
    expect(stepped(0, 1, 'box', 10)).toBe(10);
    expect(stepped(15, 1, 'box', 10)).toBe(20);
    expect(stepped(15, -1, 'box', 10)).toBe(10);
    expect(stepped(10, -1, 'box', 10)).toBe(0);
    expect(stepped(3, 1, 'item', 10)).toBe(4);
  });
});
