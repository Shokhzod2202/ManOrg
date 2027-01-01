'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Thumb } from '../../../../../components/cards';
import { Icon } from '../../../../../components/icons';
import { ErrorNote, Loaded } from '../../../../../components/ui';
import { readSaid } from '../../../../../lib/ai-manager';
import { ApiError, get, post } from '../../../../../lib/api';
import { addScan } from '../../../../../lib/basket-sync';
import { won } from '../../../../../lib/format';
import { mark, t } from '../../../../../lib/i18n';
import { scanProblem } from '../../../../../lib/scan-result';
import { useSession } from '../../../../../lib/session';
import { refreshBar } from '../../../../../lib/store-choice';
import type {
  AskAnswer,
  AskedProduct,
  Card,
  ItemRequest,
  StorePage,
} from '../../../../../lib/types';
import { TYPED } from '../../../../../lib/unregistered-report';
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

type Said =
  | { who: 'me'; text: string }
  | { who: 'ai'; kind: 'text'; text: string; chat?: boolean }
  | { who: 'ai'; kind: 'answer'; q: string; a: AskAnswer }
  | { who: 'ai'; kind: 'code'; code: string; card: Card }
  | { who: 'ai'; kind: 'cards'; cards: Card[] }
  /** The store has not turned product questions on; its staff can still answer. */
  | { who: 'ai'; kind: 'off'; q: string };

/**
 * Owner, 2027-01-01: the AI manager. It greets the shopper, says what the store has, the price,
 * whether it is in stock and on which shelf, and passes feedback to the staff. Every answer is the
 * store's own data; what it does not know, it says.
 */
export default function AiManager() {
  const { storeId } = useParams<{ storeId: string }>();
  const url = `/client/stores/${storeId}`;
  const { me } = useSession();
  const page = useLoad(() => get<StorePage>(url), [url]);
  const mine = useLoad(() => get<{ requests: ItemRequest[] }>(`${url}/item-requests`), [url]);
  const [log, setLog] = useState<Said[]>([]);
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState(false);
  const act = useAction();
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (log.length) end.current?.scrollIntoView({ block: 'end' });
  }, [log.length]);

  const say = (...s: Said[]) => setLog((l) => [...l, ...s]);
  const requests = mine.data?.requests ?? [];
  const waiting = (q: string, productId?: string) =>
    requests.some(
      (r) =>
        r.status === 'open' &&
        (productId ? r.productId === productId : r.text.toLowerCase() === q.toLowerCase()),
    );
  const want = (q: string, productId?: string) =>
    act.run(async () => {
      await post(`${url}/item-requests`, { text: q, ...(productId ? { productId } : {}) });
      await mine.reload();
      say({ who: 'ai', kind: 'text', text: t('Done. We will tell you when there is news.') });
    });
  const toStaff = (body: string) =>
    act.run(async () => {
      await post(`${url}/messages`, { body });
      say({
        who: 'ai',
        kind: 'text',
        text: t('Thank you! The staff have it and can answer you in Messages.'),
        chat: true,
      });
      return true;
    });

  const answer = async (q: string, p: StorePage): Promise<Said> => {
    const s = readSaid(q);
    if (s.kind === 'hello')
      return { who: 'ai', kind: 'text', text: t('Hello! What are you looking for?') };
    if (s.kind === 'sale') return sales(p);
    if (s.kind === 'code')
      try {
        const card = await get<Card>(`${url}/barcodes/${s.code}`);
        return { who: 'ai', kind: 'code', code: s.code, card };
      } catch (e) {
        if (!(e instanceof ApiError) || e.status === 0) throw e;
        return { who: 'ai', kind: 'text', text: scanProblem(e, null, s.code) };
      }
    if (!p.ask) return { who: 'ai', kind: 'off', q };
    const a = await get<AskAnswer>(`${url}/ask?q=${encodeURIComponent(s.q)}`);
    return { who: 'ai', kind: 'answer', q: s.q, a };
  };
  const sales = (p: StorePage): Said =>
    p.appSales.length
      ? { who: 'ai', kind: 'cards', cards: p.appSales }
      : { who: 'ai', kind: 'text', text: t('Nothing is on sale in the app right now.') };

  const submit = (e: FormEvent, p: StorePage) => {
    e.preventDefault();
    const q = text.trim();
    if (!q || act.busy) return;
    say({ who: 'me', text: q });
    setText('');
    if (feedback) {
      void toStaff(`${t('Feedback')}: ${q}`).then((ok) => {
        if (ok) setFeedback(false);
        else setText(q);
      });
      return;
    }
    void act.run(async () => {
      say(await answer(q, p));
    });
  };
  const addCode = (code: string, name: string) =>
    act.run(async () => {
      const r = await addScan(
        storeId,
        { code },
        { name, price: null },
        undefined,
        undefined,
        TYPED,
      );
      refreshBar();
      say({
        who: 'ai',
        kind: 'text',
        text:
          r.kind === 'added'
            ? t('Added {name}', { name })
            : r.kind === 'waiting'
              ? t('No connection. {name} waits as Checking and is added once it is back.', { name })
              : scanProblem(r.error, { name }, code),
      });
    });

  const row = (p: AskedProduct) => (
    <div className="line" key={p.productId} data-testid="ask-item">
      <Thumb url={p.imageUrl} />
      <div>
        <strong>{p.name}</strong>
        <div className="muted small">
          {p.price === null ? t('Price at the counter') : won(p.price)}
          {p.was ? <span className="was">{won(p.was)}</span> : null}
          {p.shelf ? (
            <b className="ai-shelf" data-testid="ask-shelf">
              {t('Shelf {label}', { label: p.shelf })}
            </b>
          ) : null}
        </div>
      </div>
      <span className={`pill ${STOCK[p.availability][1]}`}>{t(STOCK[p.availability][0])}</span>
    </div>
  );
  const card = (c: Card, action?: ReactNode) => (
    <div className="line" key={c.productId} data-testid="ai-card">
      <Thumb url={c.imageUrl} />
      <div>
        <strong>{c.name}</strong>
        <div className="muted small">
          {c.price === null ? t('Price at the counter') : won(c.price)}
          {c.was ? <span className="was">{won(c.was)}</span> : null}
        </div>
      </div>
      {action ?? <span />}
    </div>
  );
  const drawAnswer = (q: string, a: AskAnswer) => {
    const out = a.items.find((p) => p.availability === 'out');
    return (
      <div className="bubble ai-wide stack" data-testid="ask-answer">
        {a.match === 'none' ? (
          <p>{t('The store does not list “{text}”.', { text: q })}</p>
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
        {out && !waiting(out.name, out.productId) ? (
          <button
            type="button"
            disabled={act.busy}
            onClick={() => void want(out.name, out.productId)}
            data-testid="ask-back"
          >
            {t('Tell me when it is back')}
          </button>
        ) : null}
        {a.match !== 'found' && q.length > 1 && !waiting(q) ? (
          <button
            type="button"
            disabled={act.busy}
            onClick={() => void want(q)}
            data-testid="ask-want"
          >
            {t('Ask the store to bring it in')}
          </button>
        ) : null}
      </div>
    );
  };
  const draw = (s: Said) => {
    if (s.who === 'me') return <span className="bubble mine bubble-text">{s.text}</span>;
    if (s.kind === 'answer') return drawAnswer(s.q, s.a);
    if (s.kind === 'cards')
      return <div className="bubble ai-wide">{s.cards.slice(0, 20).map((c) => card(c))}</div>;
    if (s.kind === 'code')
      return (
        <div className="bubble ai-wide">
          {card(
            s.card,
            <button
              type="button"
              disabled={act.busy}
              onClick={() => void addCode(s.code, s.card.name)}
              data-testid="ai-add"
            >
              {t('Add')}
            </button>,
          )}
        </div>
      );
    if (s.kind === 'off')
      return (
        <div className="bubble" data-testid="ai-off">
          <span>{t('I cannot look up products here yet. Shall I ask the staff?')}</span>
          <button
            type="button"
            className="ghost"
            disabled={act.busy}
            onClick={() => void toStaff(s.q)}
            data-testid="ai-to-staff"
          >
            {t('Ask the staff')}
          </button>
        </div>
      );
    return (
      <div className="bubble" data-testid="ai-says">
        <span className="bubble-text">{s.text}</span>
        {s.chat ? <Link href={`/app/stores/${storeId}/chat`}>{t('Messages')}</Link> : null}
      </div>
    );
  };

  const first = (me?.name ?? '').split(' ')[0] ?? '';
  return (
    <Loaded state={page}>
      {(p) => (
        <div className="chat ai-chat" data-testid="ask">
          <div className="chat-list" aria-live="polite">
            <div className="bubble" data-testid="ai-hello">
              <b>
                {first
                  ? t('Hello, {name}! I am the AI manager of {store}.', {
                      name: first,
                      store: p.store.name,
                    })
                  : t('Hello! I am the AI manager of {store}.', { store: p.store.name })}
              </b>
              <span>
                {p.ask
                  ? t('Ask me about any product: the price, if it is in stock, where it is.')
                  : t('How can I help?')}
              </span>
            </div>
            {requests.length && !log.length ? (
              <section className="bubble ai-wide" data-testid="ask-mine">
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
            {log.map((s, i) => (
              // The conversation only grows, so the place in it is its key.
              <div key={i} className="ai-turn">
                {draw(s)}
              </div>
            ))}
            <ErrorNote error={act.error ?? mine.error} />
          </div>
          <div className="ai-dock">
            <div className="ai-chips">
              {feedback ? (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => setFeedback(false)}
                  data-testid="ai-back-to-ask"
                >
                  {t('Ask a question')}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => say({ who: 'me', text: t('On sale') }, sales(p))}
                    data-testid="ai-sales"
                  >
                    {t('On sale')}
                  </button>
                  {p.newProducts.length ? (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() =>
                        say(
                          { who: 'me', text: t('New products') },
                          { who: 'ai', kind: 'cards', cards: p.newProducts },
                        )
                      }
                      data-testid="ai-new"
                    >
                      {t('New products')}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      setFeedback(true);
                      say({
                        who: 'ai',
                        kind: 'text',
                        text: t('What should the store know? The staff will see your name.'),
                      });
                      box.current?.focus();
                    }}
                    data-testid="ai-feedback"
                  >
                    {t('Give feedback')}
                  </button>
                </>
              )}
            </div>
            <form className="chat-compose ai-compose" onSubmit={(e) => submit(e, p)}>
              <input
                ref={box}
                value={text}
                maxLength={feedback ? 900 : 120}
                enterKeyHint="send"
                aria-label={feedback ? t('Your feedback') : t('What are you looking for?')}
                placeholder={feedback ? t('Your feedback') : t('Do you have rice?')}
                onChange={(e) => setText(e.target.value)}
                data-testid="ask-input"
              />
              <button
                className="icon-btn send-btn"
                aria-label={t('Send')}
                disabled={act.busy || !text.trim()}
                data-testid="ask-send"
              >
                <Icon name="send" size={20} />
              </button>
            </form>
          </div>
          <div ref={end} className="ai-end" />
        </div>
      )}
    </Loaded>
  );
}
