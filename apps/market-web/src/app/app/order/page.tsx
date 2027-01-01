'use client';
import Link from 'next/link';
import { AiPrompt } from '../../../components/ai-prompt';
import { ORDER_PROMPT } from '../../../lib/ai-prompts';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { Icon } from '../../../components/icons';
import { OrderForm } from '../../../components/order-form';
import { Loaded, PageHead } from '../../../components/ui';
import { get } from '../../../lib/api';
import { nextCutoff, sortSuppliers, type Supplier } from '../../../lib/suppliers';
import { useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

/**
 * Decided 2026-12-08 (owner): New order is two steps: pick the supplier, then order from its
 * catalog. With one supplier the catalog opens at once.
 */
function NewOrder() {
  const params = useSearchParams();
  const router = useRouter();
  const chosen = params.get('supplier');
  const list = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const approved = sortSuppliers((list.data?.items ?? []).filter((s) => s.status === 'approved'));
  const supplier = approved.find((s) => s.organization.id === chosen) ?? null;
  const only = approved.length === 1 ? approved[0]!.organization.id : null;

  useEffect(() => {
    if (!chosen && only) router.replace(`/app/order?supplier=${only}`);
  }, [chosen, only, router]);

  return (
    <Loaded
      state={list}
      isEmpty={() => !approved.length}
      empty={t('No suppliers yet. Find one under Find suppliers.')}
    >
      {() =>
        supplier ? (
          <div className="stack">
            <div className="order-head">
              <h1>{supplier.organization.name}</h1>
              {approved.length > 1 ? (
                <Link href="/app/order" className="small">
                  {t('Change supplier')}
                </Link>
              ) : null}
              {supplier.organization.type === 'distributor' ? (
                <Link href="/app/order/standing" className="small" data-testid="so-link">
                  {t('Standing orders')}
                </Link>
              ) : null}
            </div>
            <OrderForm
              key={supplier.organization.id}
              supplier={supplier}
              openReview={params.get('review') === '1'}
              find={params.get('q') ?? ''}
            />
          </div>
        ) : (
          <div className="stack">
            <PageHead title={t('New order')} />
            <AiPrompt
              title={t('Let your AI assistant place an order from your list')}
              intro={t(
                'Copy this prompt, then give your assistant your order list or a photo of it.',
              )}
              prompt={ORDER_PROMPT}
              testId="ai-order"
            />
            {approved.some((s) => s.organization.type === 'distributor') ? (
              <Link className="card row between" href="/app/order/standing" data-testid="so-open">
                <span>
                  <strong>{t('Standing orders')}</strong>
                  <br />
                  <span className="muted small">
                    {t('The same order every week. We get it ready for you to check and place.')}
                  </span>
                </span>
                <span aria-hidden>›</span>
              </Link>
            ) : null}
            <div className="list">
              {approved.map((s) => (
                <Link
                  key={s.organization.id}
                  href={`/app/order?supplier=${s.organization.id}`}
                  className="list-row"
                  data-testid="pick-supplier"
                >
                  <span className="ico">
                    <Icon name={s.organization.type === 'distributor' ? 'truck' : 'store'} />
                  </span>
                  <span className="grow">
                    <b>{s.organization.name}</b>
                    <span className="muted small">
                      {(s.organization.type === 'distributor' && nextCutoff(s)) ||
                        t(s.organization.typeLabel)}
                    </span>
                  </span>
                  <Icon name="right" size={18} />
                </Link>
              ))}
            </div>
          </div>
        )
      }
    </Loaded>
  );
}

export default function OrderPage() {
  return (
    <Suspense>
      <NewOrder />
    </Suspense>
  );
}
