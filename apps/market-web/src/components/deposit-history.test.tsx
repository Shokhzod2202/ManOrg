import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { type Deposit } from '../lib/deposits';
import { setLocale } from '../lib/i18n';
import { DepositList, DepositTotals } from './deposit-history';

const base: Omit<Deposit, 'id' | 'result' | 'amount'> = {
  receivedAt: '2026-12-14T05:31:00.000Z',
  depositor: 'UKTAMOVMU',
  matchKind: null,
  matchLevel: null,
  matchScore: null,
  amountDiffers: false,
  matched: null,
};

describe('Transfer History list (decided 2026-12-13, issue #51)', () => {
  it('shows the empty note for a day without deposits', () => {
    setLocale('en');
    const html = renderToStaticMarkup(<DepositList items={[]} />);
    expect(html).toContain('data-testid="deposit-empty"');
    expect(html).toContain('No bank deposits on this day.');
  });

  it('never renders "Not a deposit"', () => {
    setLocale('en');
    const html = renderToStaticMarkup(
      <DepositList
        items={[
          { ...base, id: 'a', result: 'unparsed', amount: null, depositor: null },
          { ...base, id: 'b', result: 'unmatched', amount: 5700 },
        ]}
      />,
    );
    expect(html).not.toContain('Not a deposit');
    expect(html).not.toContain('data-result="unparsed"');
    expect(html.match(/data-testid="deposit-row"/g)).toHaveLength(1);
    expect(html).toContain('No matching transfer');
    expect(html).toContain('UKTAMOVMU');
    // Seoul time, not the browser's.
    expect(html).toContain('14:31');
  });

  it('shows who matched, the receipt and how close the name was', () => {
    setLocale('en');
    const html = renderToStaticMarkup(
      <DepositList
        items={[
          {
            ...base,
            id: 'c',
            result: 'approved',
            amount: 15200,
            depositor: 'KAZYBEKOVE',
            matchKind: 'truncated',
            matchLevel: 'normal',
            matchScore: 91,
            amountDiffers: true,
            matched: { kind: 'coupon', id: 'o1', receiptNo: 'A1B2C3', clientName: 'Malika' },
          },
        ]}
      />,
    );
    expect(html).toContain('Matched');
    expect(html).toContain('Malika');
    expect(html).toContain('Matched order Coupon #A1B2C3');
    expect(html).toContain('Cut-off name · Normal · 91% name · Amount differs');
  });

  it('sums up the whole day', () => {
    setLocale('ko');
    const html = renderToStaticMarkup(
      <DepositTotals
        summary={{
          count: 12,
          totalAmount: 184300,
          matched: 7,
          noMatch: 4,
          needsPerson: 1,
          autoConfirmOff: 0,
        }}
      />,
    );
    expect(html).toContain('₩184,300');
    expect(html).toContain('입금 건수');
    expect(html).toContain('일치 없음');
    expect(html).toContain('사람이 확인 1');
    expect(html).not.toContain('자동 확인이 꺼져 있었음');
    setLocale('en');
  });
});
