'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiPrompt } from '../../../../components/ai-prompt';
import { DateField } from '../../../../components/date-field';
import { ErrorNote, PageHead } from '../../../../components/ui';
import { SALES_PROMPT } from '../../../../lib/ai-prompts';
import { ApiError, post } from '../../../../lib/api';
import { count, seoulDate, shortDate, won } from '../../../../lib/format';
import { mark, t } from '../../../../lib/i18n';
import { parseText, PosFileError, readPosFile } from '../../../../lib/pos-file';
import {
  batches,
  type CheckItem,
  type Columns,
  type DayPlan,
  type Field,
  FIELDS,
  guessColumns,
  planDays,
  type PosCheck,
  readSales,
  toCheck,
} from '../../../../lib/pos-import';

const NAMES: Record<Field, string> = {
  day: mark('Date'),
  time: mark('Time'),
  barcode: mark('Barcode'),
  code: mark('Product code'),
  name: mark('Product name'),
  quantity: mark('Units sold'),
  amount: mark('Money received'),
  price: mark('Price of one'),
};
const PROBLEMS: Record<PosFileError['code'], string> = {
  OLD_EXCEL: mark(
    'This is an old Excel file (.xls). Open it and save it as .xlsx or CSV, or copy its cells and paste them below.',
  ),
  UNREADABLE: mark(
    'This file could not be read. Try a CSV or .xlsx file, or paste the cells below.',
  ),
  EMPTY: mark('There is nothing in this file.'),
};
const REASONS = {
  unknown: mark('Not in your products'),
  several: mark('More than one product has this name'),
  returned: mark('Returned as much as was sold'),
} as const;
const MOST_ITEMS = 2000;
const MOST_DAYS = 400;

/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-pos-sales-file.md): a kiosk or POS that has no way
 * to connect still gives the owner a sales file. It is read here, on the phone or PC; the owner
 * sees each day before anything is recorded, and a day that is in already is never counted twice.
 */
export default function ImportSales() {
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const picker = useRef<HTMLInputElement>(null);

  function open(name: string, rows: string[][]) {
    setProblem(null);
    if (rows.length < 2) return setProblem(t(PROBLEMS.EMPTY));
    setFile({ name, rows });
  }
  async function pick(f: File) {
    try {
      open(f.name, await readPosFile(new Uint8Array(await f.arrayBuffer())));
    } catch (e) {
      setProblem(t(PROBLEMS[e instanceof PosFileError ? e.code : 'UNREADABLE']));
    }
  }

  return (
    <div className="stack">
      <PageHead
        title={t('Bring in a sales file')}
        sub={t('For a kiosk or POS that cannot connect. You see every day before it is recorded.')}
      />
      {file ? (
        <Review
          key={file.name + file.rows.length}
          file={file}
          onOther={() => {
            setFile(null);
            setPasted('');
          }}
        />
      ) : (
        <>
          <section className="card stack">
            <p style={{ margin: 0 }}>
              {t(
                'In your POS back office, export sales by product with the date, the barcode or name, the units sold and the money.',
              )}
            </p>
            <input
              ref={picker}
              type="file"
              hidden
              accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv"
              data-testid="pos-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void pick(f);
              }}
            />
            <button type="button" onClick={() => picker.current?.click()}>
              {t('Choose the sales file')}
            </button>
            <ErrorNote error={problem} />
            <label>
              {t('Or paste the cells from a spreadsheet, with the headings')}
              <textarea
                rows={4}
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                data-testid="pos-paste"
              />
            </label>
            {pasted.trim() ? (
              <button
                type="button"
                className="ghost"
                onClick={() => open(t('Pasted cells'), parseText(pasted))}
              >
                {t('Read these cells')}
              </button>
            ) : null}
            <span className="muted small">
              {t('The file stays on this device. Only the sales you record are saved.')}
            </span>
          </section>
          <AiPrompt
            title={t('Let your AI assistant bring in sales from your POS')}
            intro={t(
              'Copy this prompt, then give your assistant the sales export from your POS back office.',
            )}
            prompt={SALES_PROMPT}
            testId="ai-pos-sales"
          />
        </>
      )}
    </div>
  );
}

/** The items go up in parts when there are very many; the days with the first part. */
async function lookUp(sales: Parameters<typeof toCheck>[0]): Promise<PosCheck> {
  const { items, days } = toCheck(sales);
  const all: CheckItem[] = [];
  let first: PosCheck | null = null;
  for (let i = 0; i < Math.max(items.length, 1); i += MOST_ITEMS) {
    const part: PosCheck = await post<PosCheck>('/market/sales/pos-check', {
      items: items.slice(i, i + MOST_ITEMS),
      days: i ? [] : days,
    });
    first ??= part;
    all.push(...part.items);
  }
  return { ...first!, items: all };
}

function Review({
  file,
  onOther,
}: {
  file: { name: string; rows: string[][] };
  onOther: () => void;
}) {
  const guess = useMemo(() => guessColumns(file.rows), [file.rows]);
  const [columns, setColumns] = useState<Columns>(guess.columns);
  const [oneDay, setOneDay] = useState(seoulDate(-1));
  const [check, setCheck] = useState<PosCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Days the person ticked or unticked; the rest follow `usual`. */
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<{ done: number; of: number } | null>(null);
  const [done, setDone] = useState<{ days: number; units: number; total: number } | null>(null);

  const named = columns.barcode >= 0 || columns.code >= 0 || columns.name >= 0;
  const ready = named && columns.quantity >= 0;
  const { sales, skipped } = useMemo(
    () => (ready ? readSales(file.rows, guess.header, columns, oneDay) : { sales: [], skipped: 0 }),
    [ready, file.rows, guess.header, columns, oneDay],
  );
  const dayCount = useMemo(() => new Set(sales.map((s) => s.day)).size, [sales]);
  const tooMany = dayCount > MOST_DAYS;

  const look = useCallback(async () => {
    try {
      setCheck(await lookUp(sales));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
    }
  }, [sales]);
  useEffect(() => {
    setCheck(null);
    if (sales.length && !tooMany) void look();
  }, [look, sales.length, tooMany]);

  const plans = useMemo(() => (check ? planDays(sales, check) : []), [check, sales]);
  const can = plans.filter((p) => p.state === 'new' || p.state === 'rest');
  // Sales recorded that day already may be the same ones, so such a day starts unticked.
  const on = (p: DayPlan) => choice[p.day] ?? p.otherUnits === 0;
  const picked = can.filter(on);
  const total = picked.reduce((n, p) => n + p.total, 0);
  const left = useMemo(() => leftOut(plans), [plans]);

  async function record() {
    setBusy({ done: 0, of: picked.length });
    setError(null);
    const sum = { days: 0, units: 0, total: 0 };
    try {
      for (const p of picked) {
        for (const b of batches(p))
          await post('/market/stock/out', {
            kind: 'sale',
            reason: `POS: ${file.name}`.slice(0, 300),
            importKey: b.key,
            lines: b.lines,
          });
        sum.days++;
        sum.units += p.units;
        sum.total += p.total;
        setBusy({ done: sum.days, of: picked.length });
      }
      setDone(sum);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
      // What went in is in; the list then shows only what is left.
      await look();
    } finally {
      setBusy(null);
    }
  }

  if (done)
    return (
      <section className="card stack" data-testid="pos-done">
        <h2 style={{ margin: 0 }}>{t('Recorded')}</h2>
        <p style={{ margin: 0 }}>
          {t('{days}, {units} sold, {amount}. Compare the total with your POS.', {
            days: count(done.days, 'day'),
            units: done.units.toLocaleString(),
            amount: won(done.total),
          })}
        </p>
        {left.length ? <LeftOutList left={left} /> : null}
        <Link className="btn" href="/app/reports">
          {t('See the sales report')}
        </Link>
        <button type="button" className="ghost" onClick={onOther}>
          {t('Bring in another file')}
        </button>
      </section>
    );

  const head = guess.header >= 0 ? file.rows[guess.header]! : [];
  const sample = file.rows[guess.header + 1] ?? [];
  const width = Math.min(40, Math.max(...file.rows.slice(0, 30).map((r) => r.length)));
  return (
    <>
      <section className="card stack">
        <div className="row between" style={{ gap: 8 }}>
          <b style={{ overflowWrap: 'anywhere' }}>{file.name}</b>
          <button type="button" className="ghost" onClick={onOther} disabled={!!busy}>
            {t('Other file')}
          </button>
        </div>
        <details open={!ready || columns.day < 0} data-testid="pos-columns">
          <summary>
            {t('Which column is which')}{' '}
            <span className="muted small">
              {ready ? t('Found by their headings. Change any that is wrong.') : null}
            </span>
          </summary>
          <div className="pos-cols">
            {FIELDS.map((f) => (
              <label key={f}>
                {t(NAMES[f])}
                <select
                  value={columns[f]}
                  disabled={!!busy}
                  data-testid={`pos-col-${f}`}
                  onChange={(e) => setColumns({ ...columns, [f]: Number(e.target.value) })}
                >
                  <option value={-1}>{t('Not in the file')}</option>
                  {Array.from({ length: width }, (_, i) => (
                    <option key={i} value={i}>
                      {head[i] || t('Column {n}', { n: i + 1 })}
                      {sample[i] ? ` (${sample[i]!.slice(0, 18)})` : ''}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>
        {columns.day < 0 ? (
          <div className="stack" style={{ gap: 6 }}>
            <b className="small">{t('The file has no dates. Which day are these sales from?')}</b>
            <DateField
              value={oneDay}
              onChange={(d) => d && setOneDay(d)}
              max={seoulDate(-1)}
              label={t('Day of these sales')}
            />
          </div>
        ) : null}
        {!ready ? (
          <div className="notice">
            {t('Choose the column with the units sold, and one that names the product.')}
          </div>
        ) : tooMany ? (
          <div className="notice error">
            {t('This file has more than {n} days. Bring it in by the year.', { n: MOST_DAYS })}
          </div>
        ) : !sales.length ? (
          <div className="notice error">{t('No sales were found with these columns.')}</div>
        ) : null}
        {skipped ? (
          <span className="muted small">
            {t('{n} rows have no date or no whole number of units, so they are left out.', {
              n: skipped,
            })}
          </span>
        ) : null}
      </section>
      <ErrorNote error={error} />
      {sales.length && !tooMany && !check ? (
        error ? (
          <button type="button" className="ghost" onClick={() => void look()}>
            {t('Try again')}
          </button>
        ) : (
          <div className="empty">{t('Loading…')}</div>
        )
      ) : null}
      {check && plans.length ? (
        <>
          <section className="card" data-testid="pos-days">
            {plans.map((p) => (
              <DayRow
                key={p.day}
                plan={p}
                on={can.includes(p) && on(p)}
                locked={!!busy || !can.includes(p)}
                onChange={(v) => setChoice({ ...choice, [p.day]: v })}
              />
            ))}
          </section>
          {left.length ? <LeftOutList left={left} /> : null}
          {can.length ? (
            <>
              <button
                type="button"
                disabled={!picked.length || !!busy}
                onClick={() => void record()}
                data-testid="pos-record"
              >
                {busy
                  ? t('Recording {done} of {of} days…', busy)
                  : t('Record {days} · {amount}', {
                      days: count(picked.length, 'day'),
                      amount: won(total),
                    })}
              </button>
              <span className="muted small">
                {t(
                  'The items leave your stock too. After bringing in older days, count your stock once.',
                )}
              </span>
            </>
          ) : (
            <div className="notice ok">{t('There is nothing new to record in this file.')}</div>
          )}
        </>
      ) : null}
    </>
  );
}

function DayRow({
  plan: p,
  on,
  locked,
  onChange,
}: {
  plan: DayPlan;
  on: boolean;
  locked: boolean;
  onChange: (on: boolean) => void;
}) {
  const note =
    p.state === 'in'
      ? t('Already in')
      : p.state === 'today'
        ? t('Not over yet. Bring it in tomorrow.')
        : p.state === 'nothing'
          ? t('None of its items are in your products')
          : p.state === 'rest'
            ? t('Partly in: these are the items that were left out')
            : null;
  return (
    <label className="check list-row" data-testid={`pos-day-${p.day}`}>
      <input
        type="checkbox"
        checked={on}
        disabled={locked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="grow">
        <b>{shortDate(p.day)}</b>
        {note ? <span className="muted small pos-note">{note}</span> : null}
        {p.otherUnits > 0 && !locked ? (
          <span className="small pos-note pos-warn">
            {t(
              '{n} sold are recorded that day already. Tick it only if they are not in this file.',
              {
                n: p.otherUnits,
              },
            )}
          </span>
        ) : null}
        {p.appUnits > 0 && !locked ? (
          <span className="muted small pos-note">
            {t('{n} sold in HayPay that day are counted on their own', { n: p.appUnits })}
          </span>
        ) : null}
        {p.unpriced > 0 ? (
          <span className="muted small pos-note">
            {t('{n} have no money in the file: your own price is used', { n: p.unpriced })}
          </span>
        ) : null}
      </span>
      {p.units ? (
        <span className="pos-sum">
          <b>{won(p.total)}</b>
          <span className="muted small">{t('{n} sold', { n: p.units.toLocaleString() })}</span>
        </span>
      ) : null}
    </label>
  );
}

function leftOut(plans: DayPlan[]) {
  const all = new Map<string, DayPlan['left'][number]>();
  for (const p of plans) {
    if (p.state === 'today') continue;
    for (const l of p.left) {
      const was = all.get(l.reason + l.label);
      all.set(l.reason + l.label, {
        ...l,
        quantity: l.quantity + (was?.quantity ?? 0),
        amount: l.amount + (was?.amount ?? 0),
      });
    }
  }
  return [...all.values()].sort((a, b) => b.amount - a.amount || b.quantity - a.quantity);
}

function LeftOutList({ left }: { left: ReturnType<typeof leftOut> }) {
  return (
    <details className="card" data-testid="pos-left">
      <summary>
        <b>{t('Items left out: {n}', { n: left.length })}</b>{' '}
        <span className="muted small">{won(left.reduce((n, l) => n + l.amount, 0))}</span>
      </summary>
      <p className="muted small">
        {t(
          'Add the product, or its barcode or code, and choose the same file again: only what was left out is recorded.',
        )}
      </p>
      {left.slice(0, 200).map((l) => (
        <div key={l.reason + l.label} className="list-row">
          <span className="grow" style={{ overflowWrap: 'anywhere' }}>
            {l.label}
            <span className="muted small pos-note">{t(REASONS[l.reason])}</span>
          </span>
          <span className="pos-sum">
            <b>{won(l.amount)}</b>
            <span className="muted small">{t('{n} sold', { n: l.quantity.toLocaleString() })}</span>
          </span>
        </div>
      ))}
    </details>
  );
}
