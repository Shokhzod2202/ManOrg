'use client';
import { useState } from 'react';
import { AiPrompt } from '../../../../components/ai-prompt';
import { OfferRows } from '../../../../components/price-comparison';
import { ShowMore, useParts } from '../../../../components/show-more';
import { Loaded, PageHead } from '../../../../components/ui';
import { COMPARE_PRICES_PROMPT } from '../../../../lib/ai-prompts';
import { get } from '../../../../lib/api';
import { won } from '../../../../lib/format';
import { t } from '../../../../lib/i18n';
import { type Compared, findCompared } from '../../../../lib/price-comparison';
import { useLoad } from '../../../../lib/use-load';

/**
 * Decided 2027-01-01 (owner): every product two or more of the store's suppliers sell, with each
 * one's price per piece. What the store pays most extra for comes first.
 */
export default function ComparePrices() {
  const state = useLoad(() => get<{ items: Compared[] }>('/market/price-comparison'));
  const [q, setQ] = useState('');
  const found = findCompared(state.data?.items ?? [], q);
  const parts = useParts(found.length, 30, q);
  return (
    <div className="stack">
      <PageHead title={t('Compare prices')} />
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('No product is sold by two of your suppliers yet. Products match by barcode.')}
      >
        {() => (
          <>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('Product or supplier')}
              aria-label={t('Product or supplier')}
            />
            <span className="muted small">{t('Price per piece')}</span>
            {!found.length ? <div className="empty">{t('No items match.')}</div> : null}
            {found.slice(0, parts.n).map((c) => (
              <section className="card compared" key={c.offers[0]!.itemId} data-testid="compared">
                <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'start' }}>
                  <b>{c.name}</b>
                  {c.payMore > 0 ? (
                    <span className="pill warn" data-testid="pay-more">
                      {t('You pay {amount} more', { amount: won(c.payMore) })}
                    </span>
                  ) : null}
                </div>
                <OfferRows c={c} />
              </section>
            ))}
            <ShowMore n={parts.n} total={found.length} more={parts.more} />
            <AiPrompt
              title={t('Let your AI assistant find the cheapest supplier')}
              intro={t('Copy this prompt into your assistant.')}
              prompt={COMPARE_PRICES_PROMPT}
              testId="ai-compare"
            />
          </>
        )}
      </Loaded>
    </div>
  );
}
