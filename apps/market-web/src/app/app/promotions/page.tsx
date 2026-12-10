'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { DateField } from '../../../components/date-field';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post } from '../../../lib/api';
import { seoulDate, shortDate } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import { useSession } from '../../../lib/session';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';

interface Audience {
  allStores: boolean;
  publicVisitors: boolean;
  groupIds: string[];
  tierIds: string[];
}

interface Promotion {
  id: string;
  title: string;
  note: string | null;
  startsOn: string;
  endsOn: string;
  audience: Audience;
  status: 'active' | 'paused' | 'ended';
  state: 'scheduled' | 'running' | 'paused' | 'ended';
  products: { id: string; name: string; shown: boolean }[];
  results?: { storesSaw: number; publicViews: number; added: number; ordered: number };
  version: number;
}

interface Group {
  id: string;
  name: string;
  archived: boolean;
  storeIds: string[];
}

interface List {
  items: Promotion[];
  groups: Group[];
  tiers: { id: string; name: string }[];
}

const STATE_PILL: Record<Promotion['state'], string> = {
  running: 'pill green',
  scheduled: 'pill',
  paused: 'pill grey',
  ended: 'pill grey',
};

/**
 * Decided 2026-12-10 (PRM-2, PRM-6): a distributor puts up to 20 products at the top of its
 * catalog for chosen stores (all, groups, price tiers) and, if wanted, public link visitors.
 * Placement only: the price is never changed here. Ending is final; pausing is not.
 */
export default function Promotions() {
  const { org } = useSession();
  const admin = org?.role === 'admin';
  const state = useLoad(() => get<List>('/market/promotions'));
  const act = useAction();
  const [making, setMaking] = useState(false);
  const [ending, setEnding] = useState<string | null>(null);

  const setStatus = async (p: Promotion, status: 'active' | 'paused') => {
    const ok = await act.run(() =>
      patch(`/market/promotions/${p.id}`, { status }, { ifMatch: p.version }),
    );
    if (ok) await state.reload();
  };
  const end = async (p: Promotion) => {
    const ok = await act.run(() => post(`/market/promotions/${p.id}/end`));
    setEnding(null);
    if (ok) await state.reload();
  };

  const audienceText = (a: Audience, d: List) => {
    const parts: string[] = [];
    if (a.allStores) parts.push(t('All my stores'));
    for (const id of a.groupIds) {
      const g = d.groups.find((x) => x.id === id);
      if (g) parts.push(g.name);
    }
    for (const id of a.tierIds) {
      const tier = d.tiers.find((x) => x.id === id);
      if (tier) parts.push(t('Tier: {name}', { name: tier.name }));
    }
    if (a.publicVisitors) parts.push(t('Visitors of my catalog link'));
    return parts.join(' · ');
  };

  return (
    <div className="stack">
      <PageHead
        title={t('Promotions')}
        sub={t('Put chosen products at the top of your catalog for chosen stores.')}
        actions={
          admin ? (
            <button onClick={() => setMaking(!making)} data-testid="promotion-new">
              {making ? t('Close') : t('New promotion')}
            </button>
          ) : null
        }
      />
      <ErrorNote error={act.error} />
      <Loaded state={state}>
        {(d) => (
          <>
            {making ? (
              <NewPromotion
                data={d}
                onDone={async () => {
                  setMaking(false);
                  await state.reload();
                }}
              />
            ) : null}
            {!d.groups.length ? (
              <div className="notice small">
                {t('To promote to some stores only, make a store group first.')}{' '}
                <Link href="/app/customers">{t('Stores')}</Link>
              </div>
            ) : null}
            {d.items.length ? (
              d.items.map((p) => (
                <section key={p.id} className="card stack" data-testid="promotion">
                  <div className="row between">
                    <b>{p.title}</b>
                    <span className={STATE_PILL[p.state]}>{t(stateLabel(p.state))}</span>
                  </div>
                  {p.note ? <span className="small">{p.note}</span> : null}
                  <span className="small muted">
                    {shortDate(p.startsOn)} – {shortDate(p.endsOn)} · {audienceText(p.audience, d)}
                  </span>
                  <span className="small">
                    {p.products.map((x, n) => (
                      <span key={x.id} className={x.shown ? '' : 'muted'}>
                        {n ? ', ' : ''}
                        {x.name}
                        {x.shown ? '' : ` (${t('not shown')})`}
                      </span>
                    ))}
                  </span>
                  {p.results ? (
                    <span className="small" data-testid="promotion-results">
                      {t('{saw} stores saw it · {added} added · {ordered} ordered', {
                        saw: p.results.storesSaw,
                        added: p.results.added,
                        ordered: p.results.ordered,
                      })}
                      {p.audience.publicVisitors
                        ? ` · ${t('{n} link views', { n: p.results.publicViews })}`
                        : ''}
                    </span>
                  ) : null}
                  {admin && p.state !== 'ended' ? (
                    ending === p.id ? (
                      <div className="notice row between">
                        <span className="small">
                          {t('End it for good? You can make a new one later.')}
                        </span>
                        <span className="row" style={{ gap: 8 }}>
                          <button className="ghost small" onClick={() => setEnding(null)}>
                            {t('Cancel')}
                          </button>
                          <button
                            className="danger small"
                            disabled={act.busy}
                            onClick={() => void end(p)}
                          >
                            {t('End promotion')}
                          </button>
                        </span>
                      </div>
                    ) : (
                      <div className="row" style={{ gap: 8 }}>
                        {p.status === 'paused' ? (
                          <button
                            className="small"
                            disabled={act.busy}
                            onClick={() => void setStatus(p, 'active')}
                          >
                            {t('Resume')}
                          </button>
                        ) : (
                          <button
                            className="ghost small"
                            disabled={act.busy}
                            onClick={() => void setStatus(p, 'paused')}
                          >
                            {t('Pause')}
                          </button>
                        )}
                        <button className="ghost small" onClick={() => setEnding(p.id)}>
                          {t('End')}
                        </button>
                      </div>
                    )
                  ) : null}
                </section>
              ))
            ) : !making ? (
              <div className="empty">
                {t('No promotions yet. Stores see promoted products first on your page.')}
              </div>
            ) : null}
          </>
        )}
      </Loaded>
    </div>
  );
}

function stateLabel(s: Promotion['state']) {
  return s === 'running'
    ? 'Running'
    : s === 'scheduled'
      ? 'Starts later'
      : s === 'paused'
        ? 'Paused'
        : 'Ended';
}

/** The form: products in the order picked, the audience and the dates (default: a week from today). */
function NewPromotion({ data, onDone }: { data: List; onDone: () => Promise<void> }) {
  const act = useAction();
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([]);
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const found = useLoad(
    () =>
      get<{ items: { id: string; name: string; hidden: boolean }[] }>(
        `/market/products?limit=20&available=true${query ? `&q=${encodeURIComponent(query)}` : ''}`,
      ),
    [query],
  );
  const [audience, setAudience] = useState<Audience>({
    allStores: true,
    publicVisitors: false,
    groupIds: [],
    tierIds: [],
  });
  const [startsOn, setStartsOn] = useState(seoulDate());
  const [endsOn, setEndsOn] = useState(seoulDate(6));
  const groups = data.groups.filter((g) => !g.archived);

  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await act.run(() =>
      post('/market/promotions', {
        title: title.trim(),
        note: note.trim() || null,
        productIds: picked.map((p) => p.id),
        audience,
        startsOn,
        endsOn,
      }),
    );
    if (ok) await onDone();
  };

  const nobody =
    !audience.allStores &&
    !audience.publicVisitors &&
    !audience.groupIds.length &&
    !audience.tierIds.length;

  return (
    <form className="card stack" onSubmit={submit} data-testid="promotion-form">
      <label>
        {t('Title')}
        <input
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('For example: New this week')}
          required
          name="title"
        />
        <FieldError fields={act.fields} name="title" />
      </label>
      <label>
        {t('Short note (optional)')}
        <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </label>

      <div className="stack" style={{ gap: 6 }}>
        <b className="small">
          {t('Products ({n} of 20), shown in this order', { n: picked.length })}
        </b>
        {picked.length ? (
          <div className="row wrap" style={{ gap: 6 }}>
            {picked.map((p) => (
              <button
                key={p.id}
                type="button"
                className="ghost small"
                onClick={() => setPicked(picked.filter((x) => x.id !== p.id))}
                aria-label={t('Remove {name}', { name: p.name })}
              >
                {p.name} ✕
              </button>
            ))}
          </div>
        ) : null}
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('Find a product')}
          data-testid="promotion-search"
        />
        <Loaded state={found} isEmpty={(d) => !d.items.length} empty={t('No products found.')}>
          {(d) => (
            <div className="row wrap" style={{ gap: 6 }}>
              {d.items
                .filter((i) => !i.hidden && !picked.some((p) => p.id === i.id))
                .slice(0, 12)
                .map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    className="small"
                    disabled={picked.length >= 20}
                    onClick={() => setPicked([...picked, { id: i.id, name: i.name }])}
                    data-testid="promotion-pick"
                  >
                    + {i.name}
                  </button>
                ))}
            </div>
          )}
        </Loaded>
        <FieldError fields={act.fields} name="productIds" />
      </div>

      <fieldset className="stack" style={{ gap: 6 }}>
        <legend className="small">
          <b>{t('Who sees it')}</b>
        </legend>
        <label className="row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={audience.allStores}
            onChange={(e) => setAudience({ ...audience, allStores: e.target.checked })}
          />
          {t('All my stores')}
        </label>
        {groups.map((g) => (
          <label key={g.id} className="row" style={{ gap: 8 }}>
            <input
              type="checkbox"
              checked={audience.groupIds.includes(g.id)}
              onChange={() =>
                setAudience({ ...audience, groupIds: toggle(audience.groupIds, g.id) })
              }
              data-testid="promotion-group"
            />
            {g.name} <span className="muted small">({g.storeIds.length})</span>
          </label>
        ))}
        {data.tiers.map((tier) => (
          <label key={tier.id} className="row" style={{ gap: 8 }}>
            <input
              type="checkbox"
              checked={audience.tierIds.includes(tier.id)}
              onChange={() =>
                setAudience({ ...audience, tierIds: toggle(audience.tierIds, tier.id) })
              }
            />
            {t('Tier: {name}', { name: tier.name })}
          </label>
        ))}
        <label className="row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={audience.publicVisitors}
            onChange={(e) => setAudience({ ...audience, publicVisitors: e.target.checked })}
          />
          {t('Visitors of my catalog link')}
        </label>
        {nobody ? <span className="field-error">{t('Choose who sees it.')}</span> : null}
        <FieldError fields={act.fields} name="audience" />
      </fieldset>

      <div className="row wrap" style={{ gap: 12 }}>
        <DateField label={t('Starts')} value={startsOn} onChange={setStartsOn} required />
        <DateField label={t('Ends')} value={endsOn} min={startsOn} onChange={setEndsOn} required />
      </div>
      <span className="small muted">
        {t('Opened on one week from today. Change it if you like.')}
      </span>
      <FieldError fields={act.fields} name="endsOn" />
      <ErrorNote error={act.error} />
      <button
        type="submit"
        disabled={act.busy || !title.trim() || !picked.length || nobody}
        data-testid="promotion-save"
      >
        {t('Start promotion')}
      </button>
    </form>
  );
}
