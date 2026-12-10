'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '../../../components/icons';
import { JoinLinkCard } from '../../../components/join-link';
import { StoreGroups } from '../../../components/store-groups';
import { Switch } from '../../../components/settings-sections';
import { type Terms, TermsForm, termsText, type TierOption } from '../../../components/terms';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, post, put } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

interface Customer {
  linkId: string;
  status: 'pending' | 'approved';
  organization: { id: string; name: string; typeLabel: string };
  tier: { id: string; name: string; discountPercent: number } | null;
  terms: Terms;
  /** Decided 2026-12-07: the store approves each delivery; off, it is confirmed when completed. */
  storeApproval: boolean;
}

/**
 * The stores that buy from this distributor. A request is accepted with the store's price tier,
 * delivery days, cut-off and minimum order (decided 2026-12-06, store plan).
 */
export default function Customers() {
  const admin = useSession().org?.role === 'admin';
  const state = useLoad(() =>
    Promise.all([
      get<{ items: Customer[] }>('/market/customers'),
      get<{ items: TierOption[] }>('/market/price-tiers'),
    ]),
  );
  // Decided 2026-12-08: unread chat messages per store.
  const chats = useLoad(() =>
    get<{ items: { partnerId: string; unread: number }[] }>('/market/chats'),
  );
  const unreadOf = (orgId: string) =>
    chats.data?.items.find((x) => x.partnerId === orgId)?.unread ?? 0;
  const act = useAction();
  const [open, setOpen] = useState<string | null>(null);

  const saveTerms = async (
    c: Customer,
    v: { tierId: string | null } & Terms,
    approveFirst: boolean,
  ) => {
    const ok = await act.run(async () => {
      if (approveFirst) await post(`/applications/${c.linkId}/approve`);
      await put(`/market/customers/${c.linkId}/terms`, v);
      return true;
    });
    if (ok) {
      setOpen(null);
      await state.reload();
    }
  };

  const setApproval = async (c: Customer, on: boolean) => {
    const ok = await act.run(() => put(`/contractors/${c.organization.id}/store-approval`, { on }));
    if (ok) await state.reload();
  };

  return (
    <div className="stack">
      <PageHead title={t('Stores')} />
      <JoinLinkCard />
      <ErrorNote error={act.error} />
      <Loaded
        state={state}
        isEmpty={([c]) => !c.items.length}
        empty={t(
          'No stores yet. Send your join link above, or stores find you in the directory once your profile is listed (Settings).',
        )}
      >
        {([c, tier]) => (
          <>
            {c.items
              .filter((x) => x.status === 'pending')
              .map((x) => (
                <section key={x.linkId} className="card stack notice-card" data-testid="request">
                  <div>
                    <h2 style={{ margin: 0 }}>
                      {t('{name} wants to order', { name: x.organization.name })}
                    </h2>
                    <span className="muted small">
                      {t('Choose its price tier and delivery days.')}
                    </span>
                  </div>
                  <TermsForm
                    tiers={tier.items}
                    tierId={null}
                    terms={x.terms}
                    submitLabel="Accept"
                    busy={act.busy}
                    onSubmit={(v) => void saveTerms(x, v, true)}
                  />
                  <button
                    className="ghost"
                    onClick={() =>
                      void act
                        .run(() => post(`/applications/${x.linkId}/reject`))
                        .then(() => state.reload())
                    }
                  >
                    {t('Decline')}
                  </button>
                </section>
              ))}
            <div className="list">
              {c.items
                .filter((x) => x.status === 'approved')
                .map((x) => (
                  <div key={x.linkId}>
                    <button
                      type="button"
                      className="list-row as-button"
                      aria-expanded={open === x.linkId}
                      onClick={() => setOpen(open === x.linkId ? null : x.linkId)}
                    >
                      <span className="ico">
                        <Icon name="store" />
                      </span>
                      <span className="grow">
                        <b>{x.organization.name}</b>
                        <span className="muted small">
                          {termsText(x.terms)}
                          {x.storeApproval ? t(' · approves each delivery') : ''}
                        </span>
                      </span>
                      {unreadOf(x.organization.id) ? (
                        <span
                          className="tab-badge"
                          aria-label={t('{n} unread', { n: unreadOf(x.organization.id) })}
                        >
                          {unreadOf(x.organization.id)}
                        </span>
                      ) : null}
                      <span className="pill">{x.tier ? x.tier.name : t('Base price')}</span>
                    </button>
                    {open === x.linkId ? (
                      <div className="stack" style={{ padding: '0 0 16px' }}>
                        <div className="row">
                          <Link
                            className="btn ghost"
                            href={`/app/customers/${x.organization.id}?tab=chat`}
                          >
                            <Icon name="chat" size={18} /> {t('Chat')}
                          </Link>
                          <Link
                            className="btn ghost"
                            href={`/app/customers/${x.organization.id}?tab=documents`}
                          >
                            <Icon name="doc" size={18} /> {t('Documents')}
                          </Link>
                        </div>
                        <Switch
                          label={t('Store approves each delivery')}
                          sub={
                            x.storeApproval
                              ? t('A delivery counts as confirmed once the store taps Approve.')
                              : t('Off: a delivery is confirmed as soon as you complete it.')
                          }
                          checked={x.storeApproval}
                          disabled={act.busy}
                          onChange={(on) => void setApproval(x, on)}
                        />
                        <TermsForm
                          tiers={tier.items}
                          tierId={x.tier?.id ?? null}
                          terms={x.terms}
                          submitLabel="Save"
                          busy={act.busy}
                          onSubmit={(v) => void saveTerms(x, v, false)}
                        />
                      </div>
                    ) : null}
                  </div>
                ))}
            </div>
          </>
        )}
      </Loaded>
      {state.data && admin ? (
        <StoreGroups
          stores={state.data[0].items
            .filter((x) => x.status === 'approved')
            .map((x) => ({ id: x.organization.id, name: x.organization.name }))}
        />
      ) : null}
    </div>
  );
}
