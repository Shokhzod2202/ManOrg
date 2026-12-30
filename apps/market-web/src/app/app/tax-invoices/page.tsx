'use client';
import { useState } from 'react';
import { type Comparison, SupplierTaxRow, TaxInvoiceForm } from '../../../components/tax-invoices';
import { AiPrompt } from '../../../components/ai-prompt';
import { Icon } from '../../../components/icons';
import { Loaded, PageHead } from '../../../components/ui';
import { taxInvoicesPrompt } from '../../../lib/ai-prompts';
import { get } from '../../../lib/api';
import { seoulDate, shortDate, won } from '../../../lib/format';
import { useHabit } from '../../../lib/habits';
import { t } from '../../../lib/i18n';
import { TAX_PERIOD_LABEL, TAX_PERIODS, type TaxPeriod, taxPeriod } from '../../../lib/tax-period';
import { useLoad } from '../../../lib/use-load';

/**
 * Decided 2026-12-29 (owner, issue 167): the store logs every payment, files the tax invoices its
 * suppliers issued on Hometax and sees the difference at the end of the tax period. It only keeps
 * track; nothing is issued here. Store admins only.
 */
export default function TaxInvoices() {
  const [kind, setKind, learned] = useHabit<TaxPeriod>('taxInvoices.period', 'half', TAX_PERIODS);
  const [back, setBack] = useState(0);
  const [adding, setAdding] = useState(false);
  const { from, to } = taxPeriod(seoulDate(), kind, back);
  const state = useLoad(
    () => get<Comparison>(`/market/tax-invoices?from=${from}&to=${to}`),
    [from, to],
  );
  const done = () => {
    setAdding(false);
    void state.reload();
  };
  const all = state.data?.items ?? [];
  const shown = all.filter((s) => s.paid || s.invoices.length);

  return (
    <div className="stack">
      <PageHead
        title={t('Tax invoices')}
        actions={
          <button onClick={() => setAdding(!adding)} disabled={!all.length} data-testid="tax-add">
            {adding ? t('Close') : t('Add a tax invoice')}
          </button>
        }
      />
      <div className="seg" role="tablist" aria-label={t('Tax period')}>
        {TAX_PERIODS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            className={kind === k ? 'on' : ''}
            onClick={() => {
              setKind(k);
              setBack(0);
            }}
          >
            {t(TAX_PERIOD_LABEL[k])}
          </button>
        ))}
      </div>
      <div className="row between" style={{ flexWrap: 'nowrap' }}>
        <button
          type="button"
          className="ghost icon-btn"
          aria-label={t('Earlier')}
          onClick={() => setBack(back + 1)}
        >
          <Icon name="back" size={20} />
        </button>
        <b data-testid="tax-period" style={{ flex: 1, minWidth: 0, textAlign: 'center' }}>
          {shortDate(from)} – {shortDate(to)}
        </b>
        <button
          type="button"
          className="ghost icon-btn"
          aria-label={t('Later')}
          disabled={back === 0}
          onClick={() => setBack(back - 1)}
        >
          <Icon name="right" size={20} />
        </button>
      </div>
      {learned ? (
        <span className="muted small">{t('Set to the period you usually pick.')}</span>
      ) : null}

      {adding ? (
        <TaxInvoiceForm suppliers={all} onDone={done} onCancel={() => setAdding(false)} />
      ) : null}

      <Loaded state={state}>
        {(c) => (
          <>
            <section className="card stack" style={{ gap: 6 }} data-testid="tax-total">
              <span className="muted small">
                {c.totals.difference < 0
                  ? t('Invoiced more than you paid')
                  : t('Paid, but no tax invoice yet')}
              </span>
              <p className="big" style={{ margin: 0 }}>
                {won(Math.abs(c.totals.difference))}
              </p>
              <span className="row between">
                <span className="muted small">{t('You paid')}</span>
                <b>{won(c.totals.paid)}</b>
              </span>
              <span className="row between">
                <span className="muted small">{t('Tax invoices, VAT included')}</span>
                <b>{won(c.totals.invoiced)}</b>
              </span>
              <span className="row between">
                <span className="muted small">{t('VAT on them')}</span>
                <b>{won(c.totals.vat)}</b>
              </span>
            </section>
            {shown.length ? (
              <div className="stack" style={{ gap: 10 }}>
                {shown.map((s) => (
                  <SupplierTaxRow key={s.supplierId} s={s} onDone={done} />
                ))}
              </div>
            ) : (
              <div className="empty">
                {all.length
                  ? t('No payments or tax invoices in these dates.')
                  : t('No suppliers yet. Find one in Suppliers.')}
              </div>
            )}
          </>
        )}
      </Loaded>

      <AiPrompt
        title={t('File them with your AI assistant')}
        intro={t(
          'It reads your Hometax list and bank statement, and files the invoices and payments after you agree.',
        )}
        prompt={taxInvoicesPrompt(from, to)}
        testId="tax-invoices-prompt"
      />
    </div>
  );
}
