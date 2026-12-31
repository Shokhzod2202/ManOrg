import { describe, expect, it } from 'vitest';
import { owed } from './status';

const p = {
  status: 'pending_payment' as const,
  payLaterAt: '2026-12-30T03:00:00Z',
  payBy: '2026-12-31',
  sentAt: null,
};

describe('Pay later (decided 2026-12-30)', () => {
  it('is due until the end of its last day, then overdue', () => {
    expect(owed(p, '2026-12-31')).toEqual({ payBy: '2026-12-31', overdue: false });
    expect(owed(p, '2027-01-01')).toEqual({ payBy: '2026-12-31', overdue: true });
  });

  it('says nothing for an ordinary purchase, a sent transfer or a paid one', () => {
    expect(owed({ ...p, payLaterAt: null, payBy: null }, '2026-12-31')).toBeNull();
    expect(owed({ ...p, sentAt: '2026-12-30T05:00:00Z' }, '2027-01-02')).toBeNull();
    expect(owed({ ...p, status: 'paid' }, '2027-01-02')).toBeNull();
  });
});
