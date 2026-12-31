'use client';

import { useState } from 'react';
import { get, post } from '../lib/api';
import { dayMonth, won } from '../lib/format';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';
import { CallClient } from './client-phone';
import { ErrorNote, Loaded } from './ui';

interface Item {
  id: string;
  receiptNo: string;
  client: { userId: string; name: string };
  amount: number;
  total: number;
  takenAt: string;
  payBy: string | null;
  overdue: boolean;
  sentAt: string | null;
  lines: { name: string; quantity: number }[];
}
interface List {
  on: boolean;
  max: number;
  days: number;
  owed: number;
  overdue: number;
  items: Item[];
}

/**
 * Decided 2026-12-30 (roadmap, Pay later): who took items to pay later, the earliest day first. A
 * transfer they send is decided in To check like any other; here the admin closes one paid another
 * way, or whose items came back. Each asks once, because the client is told.
 */
export function PayLaterList({
  onChange,
  onToCheck,
}: {
  onChange: () => void;
  onToCheck: () => void;
}) {
  const state = useLoad(() => get<List>('/checkout/pay-later'));
  const reload = () => {
    void state.reload();
    onChange();
  };
  return (
    <Loaded
      state={state}
      isEmpty={(d) => !d.items.length}
      empty={t('Nobody owes anything. Purchases clients take to pay later show here.')}
    >
      {(d) => (
        <div className="stack" data-testid="pay-later-list">
          <div className="co-money">
            <div>
              <b data-testid="pay-later-owed">{won(d.owed)}</b>
              <span className="muted small">{t('Still owed')}</span>
            </div>
            <div>
              <b>{d.overdue}</b>
              <span className="muted small">{t('Past their day')}</span>
            </div>
          </div>
          {d.items.map((i) => (
            <Owed key={i.id} item={i} onDone={reload} onToCheck={onToCheck} />
          ))}
        </div>
      )}
    </Loaded>
  );
}

function Owed({
  item: i,
  onDone,
  onToCheck,
}: {
  item: Item;
  onDone: () => void;
  onToCheck: () => void;
}) {
  const act = useAction();
  const [ask, setAsk] = useState<'paid' | 'returned' | null>(null);
  const [note, setNote] = useState('');
  const settle = async () => {
    const ok = await act.run(() =>
      post(`/checkout/pay-later/${i.id}/settle`, {
        result: ask,
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    );
    if (ok) onDone();
  };
  return (
    <section className="card stack" data-testid="pay-later-item">
      <div className="row between">
        <b>{i.client.name}</b>
        <b>{won(i.amount)}</b>
      </div>
      <div className="row between">
        <span className={`pill ${i.overdue ? 'bad' : 'grey'}`}>
          {i.payBy ? t('Pay by {day}', { day: dayMonth(i.payBy) }) : ''}
        </span>
        <CallClient userId={i.client.userId} />
      </div>
      <span className="muted small">
        {i.lines.map((l) => `${l.name} × ${l.quantity}`).join(', ')} · {i.receiptNo}
      </span>
      {i.sentAt ? (
        <button type="button" className="ghost" onClick={onToCheck} data-testid="pay-later-check">
          {t('They sent a transfer. Check it')}
        </button>
      ) : ask ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void settle();
          }}
        >
          <b>
            {ask === 'paid'
              ? t('Did you get {amount} from {name}?', {
                  amount: won(i.amount),
                  name: i.client.name,
                })
              : t('Did all the items come back? {name} will owe nothing.', { name: i.client.name })}
          </b>
          <label>
            {ask === 'paid' ? t('Note (optional)') : t('What happened')}
            <input
              value={note}
              maxLength={300}
              required={ask === 'returned'}
              onChange={(e) => setNote(e.target.value)}
              placeholder={ask === 'paid' ? t('For example: cash') : undefined}
              data-testid="pay-later-note"
            />
          </label>
          <ErrorNote error={act.error} />
          <div className="row">
            <button disabled={act.busy} data-testid="pay-later-confirm">
              {ask === 'paid' ? t('Yes, paid') : t('Yes, they came back')}
            </button>
            <button type="button" className="ghost" onClick={() => setAsk(null)}>
              {t('Not now')}
            </button>
          </div>
        </form>
      ) : (
        <div className="row wrap">
          <button
            type="button"
            className="ghost"
            onClick={() => setAsk('paid')}
            data-testid="pay-later-paid"
          >
            {t('Paid another way')}
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => setAsk('returned')}
            data-testid="pay-later-returned"
          >
            {t('Items came back')}
          </button>
        </div>
      )}
    </section>
  );
}
