'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SHELVES_PROMPT } from '../lib/ai-prompts';
import { ApiError, get, put } from '../lib/api';
import { t } from '../lib/i18n';
import { scaleItemBarcodes } from '../lib/scale-barcode';
import { matchesSearch } from '../lib/search';
import { runsStore, useSession } from '../lib/session';
import { labelShelf, labelsFor, labelText, shelfName } from '../lib/shelves';
import { useAction, useLoad } from '../lib/use-load';
import { AiPrompt } from './ai-prompt';
import { Icon } from './icons';
import { OnBody } from './on-body';
import { Qr } from './qr';
import { Scanner } from './scanner';
import { Switch } from './settings-sections';
import { ErrorNote, Loaded, PageHead } from './ui';

interface Item {
  productId: string;
  name: string;
  productCode: string | null;
  shelf: string | null;
  barcodes: string[];
}
interface Data {
  on: boolean;
  shelves: string[];
  items: Item[];
}
type Placed = { productId: string; name: string; before: string | null; shelf: string | null };

/**
 * Decided 2026-12-30: which shelf each product is on, for shops that turn it on. Scan a shelf's
 * label, then the products on it: each is saved at once, with Undo.
 */
export function Shelves() {
  const { org } = useSession();
  const admin = runsStore(org);
  const state = useLoad(() => get<Data>('/market/shelves'), []);
  const act = useAction();
  const [tab, setTab] = useState<'place' | 'find' | 'labels'>('place');
  const turn = (on: boolean) =>
    act.run(async () => {
      await put('/market/shelves', { on });
      await state.reload();
    });
  return (
    <div className="stack" data-testid="shelves">
      <PageHead title={t('Shelves')} sub={t('Which shelf each product is on.')} />
      <ErrorNote error={act.error} />
      <Loaded state={state}>
        {(d) =>
          !d.on ? (
            <section className="card stack" data-testid="shelves-off">
              <p style={{ margin: 0 }}>
                {t(
                  'Stick labels like A1 and A2 on your shelves, scan a label, then scan the products on it. A whole shelf takes a minute or two, and everyone can look up where a product is.',
                )}
              </p>
              {admin ? (
                <button
                  type="button"
                  disabled={act.busy}
                  onClick={() => void turn(true)}
                  data-testid="shelves-on"
                >
                  {t('Turn on shelf locations')}
                </button>
              ) : (
                <span className="muted small">{t('An admin can turn it on.')}</span>
              )}
            </section>
          ) : (
            <div className="stack">
              <div className="seg" role="tablist">
                {(
                  [
                    ['place', t('Put on shelf')],
                    ['find', t('Where is it?')],
                    ['labels', t('Labels')],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={tab === v}
                    className={tab === v ? 'on' : ''}
                    onClick={() => setTab(v)}
                    data-testid={`shelves-${v}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {tab === 'place' ? (
                <Place d={d} reload={() => void state.reload()} onLabels={() => setTab('labels')} />
              ) : tab === 'find' ? (
                <Find d={d} reload={() => void state.reload()} />
              ) : (
                <>
                  <Labels />
                  <AiPrompt
                    title={t('Let your AI assistant record the shelves')}
                    intro={t(
                      'Copy this prompt, then give your assistant a list or photos of your shelves.',
                    )}
                    prompt={SHELVES_PROMPT}
                    testId="ai-shelves"
                  />
                  {admin ? (
                    <section className="card">
                      <Switch
                        label={t('Shelf locations')}
                        sub={t('Turning it off keeps what you recorded.')}
                        checked
                        disabled={act.busy}
                        onChange={(on) => void turn(on)}
                      />
                    </section>
                  ) : null}
                </>
              )}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

/** Picks a shelf: the ones in use, or a new one typed. */
function PickShelf({
  shelves,
  onPick,
  busy,
}: {
  shelves: string[];
  onPick: (shelf: string) => void;
  busy?: boolean;
}) {
  const [typed, setTyped] = useState('');
  const name = shelfName(typed);
  const pick = () => {
    if (!name) return;
    onPick(name);
    setTyped('');
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      {shelves.length ? (
        <div className="chip-scroll" role="group" aria-label={t('Shelf')}>
          {shelves.map((s) => (
            <button
              key={s}
              type="button"
              className="chip-btn"
              disabled={busy}
              onClick={() => onPick(s)}
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}
      <div className="row">
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            pick();
          }}
          placeholder={t('Or type a shelf, like A1')}
          aria-label={t('Shelf')}
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={6}
          style={{ flex: 1, minWidth: 0 }}
        />
        <button type="button" className="ghost" disabled={!name || busy} onClick={pick}>
          {t('Choose')}
        </button>
      </div>
    </div>
  );
}

function Place({ d, reload, onLabels }: { d: Data; reload: () => void; onLabels: () => void }) {
  const [shelf, setShelf] = useState<string | null>(null);
  const [done, setDone] = useState<Placed[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const act = useAction();
  const { run } = act;
  const save = useCallback(
    (to: string | null, id: string) =>
      run(async () => {
        const r = await put<{ items: Omit<Placed, 'shelf'>[] }>('/market/shelves/products', {
          shelf: to,
          productIds: [id],
        });
        return r.items[0]!;
      }),
    [run],
  );
  const onCode = useCallback(
    async (code: string) => {
      setNote(null);
      const label = labelShelf(code);
      if (label) {
        setShelf(label);
        setDone([]);
        return;
      }
      if (!shelf) {
        setNote(t('Scan the shelf label first, or pick the shelf below.'));
        return;
      }
      const want = [code, ...scaleItemBarcodes(code)];
      let id = d.items.find((p) => p.barcodes.some((b) => want.includes(b)))?.productId;
      if (!id)
        try {
          // Another way of writing the same barcode: the server knows them all.
          id = (
            await get<{ product: { id: string } }>(`/market/barcodes/${encodeURIComponent(code)}`)
          ).product.id;
        } catch (e) {
          setNote(
            e instanceof ApiError && e.status === 404
              ? t('No product has barcode {code}. Add it under products.', { code })
              : t('Could not look it up.'),
          );
          return;
        }
      const r = await save(shelf, id);
      if (r) setDone((was) => [{ ...r, shelf }, ...was.filter((x) => x.productId !== r.productId)]);
    },
    [d.items, shelf, save],
  );
  const undo = async (p: Placed) => {
    if (await save(p.before, p.productId))
      setDone((was) => was.filter((x) => x.productId !== p.productId));
  };
  // What was placed shows on Where is it? and in the chips once this shelf is done.
  useEffect(() => () => reload(), [shelf]);
  const count = new Set([
    ...d.items.filter((p) => p.shelf === shelf).map((p) => p.productId),
    ...done.map((p) => p.productId),
  ]).size;
  return (
    <div className="stack" data-testid="shelf-place">
      <section className="card stack">
        {shelf ? (
          <div className="row between">
            <span>
              <span className="muted small">{t('Shelf')}</span>
              <b className="shelf-now" data-testid="shelf-now">
                {shelf}
              </b>
            </span>
            <button
              type="button"
              className="ghost small-btn"
              onClick={() => {
                setShelf(null);
                setDone([]);
              }}
              data-testid="shelf-other"
            >
              {t('Another shelf')}
            </button>
          </div>
        ) : null}
        <p className="muted small" style={{ margin: 0 }}>
          {shelf
            ? t('Now scan every product on this shelf. {n} are on it.', { n: count })
            : t('First scan the label on the shelf.')}
        </p>
        <Scanner onCode={(c) => void onCode(c)} live />
        {note ? <div className="notice">{note}</div> : null}
        <ErrorNote error={act.error} />
        {shelf ? null : (
          <>
            <PickShelf shelves={d.shelves} onPick={setShelf} />
            {d.shelves.length ? null : (
              <button type="button" className="link small" onClick={onLabels}>
                {t('No labels yet? Print them.')}
              </button>
            )}
          </>
        )}
      </section>
      {done.length ? (
        <section className="card list" data-testid="shelf-done">
          {done.map((p) => (
            <div key={p.productId} className="list-row">
              <span className="grow">
                <b>{p.name}</b>
                <span className="muted small">
                  {p.before && p.before !== p.shelf
                    ? t('{from} → {to}', { from: p.before, to: p.shelf ?? '' })
                    : `✓ ${p.shelf}`}
                </span>
              </span>
              <button
                type="button"
                className="link small"
                disabled={act.busy}
                onClick={() => void undo(p)}
              >
                {t('Undo')}
              </button>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

function Find({ d, reload }: { d: Data; reload: () => void }) {
  const [q, setQ] = useState('');
  const [on, setOn] = useState<string>('');
  const [open, setOpen] = useState<string | null>(null);
  const act = useAction();
  const none = d.items.filter((p) => !p.shelf).length;
  const rows = useMemo(
    () =>
      d.items.filter(
        (p) =>
          (!on || (on === 'none' ? !p.shelf : p.shelf === on)) &&
          (!q.trim() ||
            p.barcodes.some((b) => [q.trim(), ...scaleItemBarcodes(q.trim())].includes(b)) ||
            matchesSearch(q, [p.name, p.productCode])),
      ),
    [d.items, on, q],
  );
  const move = async (id: string, shelf: string | null) => {
    const ok = await act.run(async () => {
      await put('/market/shelves/products', { shelf, productIds: [id] });
      return true;
    });
    if (ok) {
      setOpen(null);
      reload();
    }
  };
  return (
    <div className="stack" data-testid="shelf-find">
      <div className="order-search">
        <span className="order-search-box">
          <Icon name="search" size={18} />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Search name, code or barcode')}
            aria-label={t('Search')}
            enterKeyHint="search"
          />
        </span>
        <Scanner
          compact
          onCode={(c) => {
            const label = labelShelf(c);
            setOn(label ?? '');
            setQ(label ? '' : c);
          }}
        />
      </div>
      <div className="chip-scroll" role="group" aria-label={t('Shelf')}>
        {[
          ['', t('All'), d.items.length] as const,
          ...(none ? [['none', t('No shelf yet'), none] as const] : []),
          ...d.shelves.map((s) => [s, s, d.items.filter((p) => p.shelf === s).length] as const),
        ].map(([v, label, n]) => (
          <button
            key={v}
            type="button"
            className={`chip-btn${on === v ? ' on' : ''}`}
            aria-pressed={on === v}
            onClick={() => setOn(v)}
          >
            {label} <span className="chip-n">{n}</span>
          </button>
        ))}
      </div>
      <ErrorNote error={act.error} />
      {rows.length ? (
        <div className="card list">
          {rows.slice(0, 100).map((p) => (
            <div key={p.productId} className="stack" style={{ gap: 0 }}>
              <button
                type="button"
                className="list-row shelf-row"
                aria-expanded={open === p.productId}
                onClick={() => setOpen(open === p.productId ? null : p.productId)}
              >
                <span className="grow">{p.name}</span>
                <span className={`pill${p.shelf ? '' : ' grey'}`}>{p.shelf ?? '—'}</span>
              </button>
              {open === p.productId ? (
                <div className="stack shelf-move">
                  <PickShelf
                    shelves={d.shelves.filter((s) => s !== p.shelf)}
                    busy={act.busy}
                    onPick={(s) => void move(p.productId, s)}
                  />
                  {p.shelf ? (
                    <button
                      type="button"
                      className="link small"
                      disabled={act.busy}
                      onClick={() => void move(p.productId, null)}
                    >
                      {t('Take it off the shelf')}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
          {rows.length > 100 ? (
            <p className="muted small">
              {t('{n} more. Search to find them.', { n: rows.length - 100 })}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="empty">
          {t('Nothing matches. Clear the search or pick another filter.')}
        </div>
      )}
    </div>
  );
}

function Labels() {
  const [rows, setRows] = useState('3');
  const [each, setEach] = useState('4');
  const labels = labelsFor(Number(rows) || 0, Number(each) || 0);
  /** Counts up with every print, so a second one works where the phone never says it is done. */
  const [printing, setPrinting] = useState(0);
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add('print-shelves');
    // The QR codes draw a moment after the sheet appears.
    const wait = setTimeout(() => window.print(), 400);
    const done = () => setPrinting(0);
    window.addEventListener('afterprint', done);
    return () => {
      clearTimeout(wait);
      window.removeEventListener('afterprint', done);
      document.body.classList.remove('print-shelves');
    };
  }, [printing]);
  const num = (label: string, value: string, set: (v: string) => void, max: number) => (
    <label style={{ flex: 1 }}>
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  return (
    <section className="card stack" data-testid="shelf-labels">
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Each rack gets a letter and each of its shelves a number. Print, cut and stick them on.',
        )}
      </p>
      <div className="row">
        {num(t('Racks'), rows, setRows, 26)}
        {num(t('Shelves on each'), each, setEach, 30)}
      </div>
      {labels.length ? (
        <>
          <div className="shelf-sheet" aria-hidden>
            {labels.slice(0, 3).map((l) => (
              <Label key={l} shelf={l} />
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPrinting((n) => n + 1)}
            data-testid="print-labels"
          >
            {t('Print {n} labels ({from}–{to})', {
              n: labels.length,
              from: labels[0]!,
              to: labels[labels.length - 1]!,
            })}
          </button>
        </>
      ) : null}
      {printing ? (
        <OnBody>
          <div className="shelf-sheet shelf-print" data-testid="shelf-print">
            {labels.map((l) => (
              <Label key={l} shelf={l} />
            ))}
          </div>
        </OnBody>
      ) : null}
    </section>
  );
}

function Label({ shelf }: { shelf: string }) {
  return (
    <div className="shelf-label">
      <Qr text={labelText(shelf)} size={84} label={shelf} />
      <b>{shelf}</b>
    </div>
  );
}
