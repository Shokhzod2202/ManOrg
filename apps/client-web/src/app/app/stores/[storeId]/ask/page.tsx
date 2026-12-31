'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Thumb } from '../../../../../components/cards';
import { ErrorNote, Loaded } from '../../../../../components/ui';
import { get, post } from '../../../../../lib/api';
import { won } from '../../../../../lib/format';
import { mark, t } from '../../../../../lib/i18n';
import type { AskAnswer, AskedProduct, ItemRequest } from '../../../../../lib/types';
import { useAction, useLoad } from '../../../../../lib/use-load';

const STOCK: Record<AskedProduct['availability'], [string, string]> = {
  in_stock: [mark('In stock'), 'ok'],
  out: [mark('Sold out'), 'grey'],
  ask_staff: [mark('Ask the staff'), 'warn'],
};
const STATUS: Record<ItemRequest['status'], [string, string]> = {
  open: [mark('Waiting'), 'warn'],
  arrived: [mark('In the store now'), 'ok'],
  declined: [mark('Not coming'), 'grey'],
};

/**
 * Roadmap "Store AI for shoppers", base version: does the store have it, what does it cost, what
 * else fits. Every answer is the store's own data; what it does not know, it says.
 */
export default function AskStore() {
  const { storeId } = useParams<{ storeId: string }>();
  const mine = useLoad(
    () => get<{ requests: ItemRequest[] }>(`/client/stores/${storeId}/item-requests`),
    [storeId],
  );
  const [q, setQ] = useState('');
  const [answer, setAnswer] = useState<{ q: string; a: AskAnswer } | null>(null);
  const act = useAction();

  const ask = () =>
    act.run(async () => {
      const text = q.trim();
      const a = await get<AskAnswer>(`/client/stores/${storeId}/ask?q=${encodeURIComponent(text)}`);
      setAnswer({ q: text, a });
    });
  const want = (text: string, productId?: string) =>
    act.run(async () => {
      await post(`/client/stores/${storeId}/item-requests`, {
        text,
        ...(productId ? { productId } : {}),
      });
      await mine.reload();
    });

  return (
    <Loaded state={mine}>
      {({ requests }) => {
        const waiting = (text: string, productId?: string) =>
          requests.some(
            (r) =>
              r.status === 'open' &&
              (productId ? r.productId === productId : r.text.toLowerCase() === text.toLowerCase()),
          );
        const row = (p: AskedProduct) => (
          <div className="line" key={p.productId} data-testid="ask-item">
            <Thumb url={p.imageUrl} />
            <div>
              <strong>{p.name}</strong>
              <div className="muted small">
                {p.price === null ? t('Price at the counter') : won(p.price)}
                {p.was ? <span className="was">{won(p.was)}</span> : null}
              </div>
            </div>
            <span className={`pill ${STOCK[p.availability][1]}`}>
              {t(STOCK[p.availability][0])}
            </span>
          </div>
        );
        const a = answer?.a;
        const out = a?.items.filter((p) => p.availability === 'out') ?? [];
        return (
          <div className="stack" data-testid="ask">
            <header>
              <h1>{t('Ask the store')}</h1>
              <p className="muted small">
                {t('Write what you are looking for, in your language.')}
              </p>
            </header>
            <form
              className="ask-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim()) void ask();
              }}
            >
              <input
                value={q}
                maxLength={120}
                enterKeyHint="search"
                aria-label={t('What are you looking for?')}
                placeholder={t('Do you have rice?')}
                onChange={(e) => setQ(e.target.value)}
                data-testid="ask-input"
              />
              <button type="submit" disabled={act.busy || !q.trim()} data-testid="ask-send">
                {act.busy ? t('Working…') : t('Ask')}
              </button>
            </form>
            <ErrorNote error={act.error} />
            {answer && a ? (
              <section className="card stack" data-testid="ask-answer" aria-live="polite">
                {a.match === 'none' ? (
                  <p>{t('The store does not list “{text}”.', { text: answer.q })}</p>
                ) : a.match === 'close' ? (
                  <p>{t('Nothing has exactly that name. These are the closest:')}</p>
                ) : null}
                {a.items.length ? <div>{a.items.map(row)}</div> : null}
                {a.more ? (
                  <p className="muted small">
                    {t('{n} more fit. Add a word to narrow it down.', { n: a.more })}
                  </p>
                ) : null}
                {a.instead.length ? (
                  <div data-testid="ask-instead">
                    <h2 className="ask-more">{t('In stock instead')}</h2>
                    {a.instead.map(row)}
                  </div>
                ) : null}
                {a.together.length ? (
                  <div data-testid="ask-together">
                    <h2 className="ask-more">{t('Often bought with it')}</h2>
                    {a.together.map(row)}
                  </div>
                ) : null}
                {out.slice(0, 1).map((p) =>
                  waiting(p.name, p.productId) ? null : (
                    <button
                      key={p.productId}
                      type="button"
                      disabled={act.busy}
                      onClick={() => void want(p.name, p.productId)}
                      data-testid="ask-back"
                    >
                      {t('Tell me when it is back')}
                    </button>
                  ),
                )}
                {a.match !== 'found' && answer.q.length > 1 && !waiting(answer.q) ? (
                  <button
                    type="button"
                    disabled={act.busy}
                    onClick={() => void want(answer.q)}
                    data-testid="ask-want"
                  >
                    {t('Ask the store to bring it in')}
                  </button>
                ) : null}
                <Link
                  href={`/app/stores/${storeId}/chat`}
                  className="btn ghost"
                  data-testid="ask-chat"
                >
                  {t('Message the store')}
                </Link>
              </section>
            ) : null}
            {requests.length ? (
              <section className="card" data-testid="ask-mine">
                <h2 className="ask-more">{t('What you asked for')}</h2>
                {requests.map((r) => (
                  <div className="row between ask-request" key={r.id}>
                    <span>
                      {r.text}
                      {r.note ? <span className="muted small ask-note">“{r.note}”</span> : null}
                    </span>
                    <span className={`pill ${STATUS[r.status][1]}`}>{t(STATUS[r.status][0])}</span>
                  </div>
                ))}
              </section>
            ) : null}
            <p className="muted small">
              {t(
                'Answers come from the store’s own list. Stock can change while you are on your way.',
              )}
            </p>
          </div>
        );
      }}
    </Loaded>
  );
}
