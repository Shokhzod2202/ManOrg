'use client';

import { confirmAction } from '../../../components/confirm';
import { sortProducts, useProductSort } from '../../../lib/product-sort';
import { useEffect, useRef, useState } from 'react';
import { Empty, ErrorBox, Flag, Icon, Loading, PageHead } from '../../../components/ui';
import {
  ApiError,
  del,
  formatDate,
  formatTime,
  formatMinutes,
  get,
  patch,
  post,
  put,
  type Schemas,
  today,
} from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useApi } from '../../../lib/use-api';
import { flagText, t } from '../../../lib/i18n';
import { won } from '../../../components/orders/value';
import { EmployeeDays, monthLabel, shiftMonth } from '../../../components/output/employee-days';
import { AdminOutputEditor } from '../../../components/output/admin-output-editor';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { punchError, sendPunch } from '../../../lib/punch';
import { toast } from '../../../lib/toast';
import { PinnedTasks } from '../../../components/tasks/pinned-tasks';
import { Select } from '../../../components/select';

type Product = Schemas['Product'];

/** The day before a YYYY-MM-DD date. */
const dayBefore = (d: string) =>
  new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
type Team = Schemas['Team'];
type History = Schemas['OutputHistory'];
type ShiftOutput = Schemas['ShiftOutputDashboard'];

export default function OutputPage() {
  const { admin } = useSession();
  return admin ? <AdminOutput /> : <MyOutput />;
}

/** OUT-1 to OUT-4: personal lines, or team lines counted once and shared equally. */
function MyOutput() {
  const { me } = useSession();
  const [date, setDate] = useState(today());
  const products = useApi<{ items: Product[] }>(me ? `/employees/${me.id}/products` : null);
  // Decided 2026-11-30: a product's recipe is one tap away.
  const recipes = useApi<{ items: Schemas['RecipeSummary'][] }>('/recipes');
  const recipeOf = new Map((recipes.data?.items ?? []).map((r) => [r.productId, r.id]));
  const [productSort] = useProductSort();
  const teams = useApi<{ items: Team[] }>('/teams');
  const history = useApi<History>(`/output?from=${date}&to=${date}`);
  const [mode, setMode] = useState<string>('personal');
  const [qty, setQty] = useState<Record<string, Record<string, number>>>({});
  const [cleaning, setCleaning] = useState(0);
  const [err, setErr] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  // Decided 2026-11-30: the boxes are for what was made since the last save and are added to the
  // saved numbers; "Correct saved numbers" switches to changing the saved totals themselves.
  const [editing, setEditing] = useState(false);
  const prefill = useRef<Record<string, Record<string, number>> | null>(null);
  const [busy, setBusy] = useState(false);
  // Decided 2026-11-29: End shift sends people here when the day's output is missing.
  const [endLink, setEndLink] = useState(false);
  const [ending, setEnding] = useState(false);
  const [endErr, setEndErr] = useState<ApiError | null>(null);
  const router = useRouter();
  // Decided 2026-11-29: output counts on the day the shift started; a night shift that started
  // yesterday opens on yesterday.
  const card = useApi<Schemas['PunchCard']>('/punch/card');
  const shiftDay = card.data?.outputDate ?? null;
  // Decided 2026-12-03: after End shift (the link, or the server remembering that End shift was
  // pressed), saving the output also ends the shift: "Save output and end shift".
  // The link counts at once, before the punch card has loaded (endNow checks the shift itself).
  const endAfter = card.data?.status !== 'off' && (endLink || card.data?.endRequested === true);
  const [fromLink, setFromLink] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const d = q.get('date');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today()) {
      setDate(d);
      setFromLink(true);
    }
    if (q.get('end') === '1') setEndLink(true);
    // Decided 2026-11-30: a finished cook offers its pieces here, ready to save.
    const add = q.get('add');
    const n = Number(q.get('n'));
    if (add && Number.isFinite(n) && n > 0) {
      prefill.current = { personal: { [add]: Math.round(n) } };
      setQty(prefill.current);
    }
  }, []);
  const [followed, setFollowed] = useState(false);
  useEffect(() => {
    if (followed || fromLink || !shiftDay) return;
    setFollowed(true);
    if (shiftDay !== today()) setDate(shiftDay);
  }, [shiftDay, fromLink, followed]);
  /** Ends the shift after the output is saved; says so, and goes home unless asked to stay. */
  async function endNow(stay = false) {
    setEndErr(null);
    setEnding(true);
    try {
      const now = await get<Schemas['PunchCard']>('/punch/card');
      if (now.status === 'off') return router.push('/app');
      const res = await sendPunch('end', Boolean(now.needsLocation ?? now.startNeedsLocation));
      if (res.endRefused) {
        setEndErr(
          new ApiError(
            409,
            'OUTPUT_NEEDED',
            t('Your output for {date} is not saved yet.', {
              date: formatDate(res.endRefused.shiftDate),
            }),
          ),
        );
        return;
      }
      toast.ok(
        t('Shift ended'),
        t('Ended at {time}. Good work!', { time: formatTime(res.serverTime) }),
      );
      if (stay) card.reload();
      else router.push('/app');
    } catch (e) {
      setEndErr(punchError(e as ApiError));
    } finally {
      setEnding(false);
    }
  }

  /** What the person saved for the day: own lines (personal and team lines they logged). */
  const savedTotals = (): Record<string, Record<string, number>> => {
    const d = history.data?.days.find((x) => x.date === date);
    const next: Record<string, Record<string, number>> = { personal: {} };
    d?.personal.forEach(
      (l) => ((next.personal as Record<string, number>)[l.productId] = l.quantity),
    );
    // Only the person's own team lines are theirs to change; a teammate's show read-only.
    d?.team
      .filter((l) => l.loggedBy === me?.id)
      .forEach((l) => {
        next[l.team.id] ??= {};
        (next[l.team.id] as Record<string, number>)[l.productId] = l.quantity;
      });
    return next;
  };
  // Decided 2026-12-02: cleaning time in minutes everywhere on screen.
  const savedCleaning = history.data?.days.find((x) => x.date === date)?.cleaningMinutes ?? 0;
  // Empty boxes for a new day; the saved totals only while correcting them.
  useEffect(() => {
    if (editing) {
      setQty(savedTotals());
      setCleaning(savedCleaning);
    } else {
      setQty(prefill.current ?? {});
      prefill.current = null;
      setCleaning(0);
    }
  }, [date, editing, editing ? history.data : null]);

  /**
   * Decided 2026-11-29: "I made nothing" saves the day with no output (cleaning hours kept); from
   * End shift it also ends the shift.
   */
  async function madeNothing() {
    const ok = await confirmAction(
      t('Save that you made nothing on {date}?', { date: formatDate(date) }),
      { confirmLabel: endAfter ? t('Save and end shift') : t('Save') },
    );
    if (!ok) return;
    setErr(null);
    try {
      await put(`/output/${date}`, {
        lines: [],
        cleaningMinutes: savedCleaning + cleaning,
        madeNothing: true,
      });
      setSaved(true);
      toast.ok(t('Saved: nothing made on {date}', { date: formatDate(date) }));
      history.reload();
      if (endAfter) await endNow();
    } catch (e) {
      setErr(e as ApiError);
    }
  }

  async function save() {
    if (busy) return;
    setErr(null);
    setSaved(false);
    setNotices([]);
    const entered = Object.entries(qty).flatMap(([key, m]) =>
      Object.entries(m)
        .filter(([, q]) => q > 0)
        .map(([productId, quantity]) => ({ key, productId, quantity })),
    );
    if (!editing && !entered.length && !(cleaning > 0)) {
      toast.error(t('Nothing to save'), t('Enter how many you made first.'));
      return;
    }
    // Adding: the saved numbers plus what was entered now. Correcting: what is in the boxes.
    const totals = editing ? qty : savedTotals();
    if (!editing) {
      for (const e of entered) {
        totals[e.key] ??= {};
        (totals[e.key] as Record<string, number>)[e.productId] =
          ((totals[e.key] as Record<string, number>)[e.productId] ?? 0) + e.quantity;
      }
    }
    const lines = Object.entries(totals).flatMap(([key, m]) =>
      Object.entries(m)
        .filter(([, q]) => q > 0)
        .map(([productId, quantity]) => ({
          productId,
          quantity,
          teamId: key === 'personal' ? null : key,
        })),
    );
    const cleaningTotal = editing ? cleaning : Math.min(1440, savedCleaning + cleaning);
    // Decided 2026-11-29: more made alone on a day the product was also made in a team is
    // asked first.
    const savedDay = history.data?.days.find((d) => d.date === date);
    const hadAlone = new Map(savedDay?.personal.map((l) => [l.productId, l.quantity]) ?? []);
    const inTeam = new Map<string, { quantity: number; with: string }>();
    for (const l of savedDay?.team ?? []) {
      if (l.loggedBy === me?.id) continue;
      inTeam.set(l.productId, {
        quantity: l.quantity,
        with: l.members
          .filter((m) => m.id !== me?.id)
          .map((m) => m.name)
          .join(', '),
      });
    }
    for (const l of lines) {
      if (!l.teamId || inTeam.has(l.productId)) continue;
      const tm = teams.data?.items.find((x) => x.id === l.teamId);
      inTeam.set(l.productId, {
        quantity: l.quantity,
        with:
          tm?.members
            .filter((m) => m.id !== me?.id)
            .map((m) => m.name)
            .join(', ') ?? '',
      });
    }
    const alone = lines.filter(
      (l) => !l.teamId && inTeam.has(l.productId) && l.quantity > (hadAlone.get(l.productId) ?? 0),
    );
    let confirmAlone = false;
    if (alone.length) {
      const name = (id: string) => list.find((p) => p.id === id)?.name ?? '';
      const ok = await confirmAction(
        alone
          .map((l) =>
            t('Did you make {n} {product} alone, beside the {team} you made with {with}?', {
              n: l.quantity - (hadAlone.get(l.productId) ?? 0),
              product: name(l.productId),
              team: inTeam.get(l.productId)!.quantity,
              with: inTeam.get(l.productId)!.with,
            }),
          )
          .join(' '),
        { confirmLabel: t('Yes, alone as well') },
      );
      if (!ok) return;
      confirmAlone = true;
    }
    setBusy(true);
    try {
      const res = await put<Schemas['OutputDay'] & { notices: Notice[] }>(`/output/${date}`, {
        lines,
        cleaningMinutes: cleaningTotal,
        confirmAlone,
      });
      setNotices(res.notices ?? []);
      setSaved(true);
      const name = (id: string) => list.find((p) => p.id === id)?.name ?? '';
      const total = (id: string) =>
        lines.filter((l) => l.productId === id).reduce((n, l) => n + l.quantity, 0);
      toast.ok(
        editing ? t('Saved numbers corrected') : t('Output saved'),
        editing
          ? formatDate(date)
          : [
              ...entered.map((e) =>
                t('{product} +{n} (total {total})', {
                  product: name(e.productId),
                  n: e.quantity,
                  total: total(e.productId),
                }),
              ),
              ...(cleaning > 0 ? [t('Cleaning +{n} min', { n: cleaning })] : []),
            ].join(' · '),
      );
      // Ready for the next numbers.
      setQty({});
      setCleaning(0);
      setEditing(false);
      if (res.notices?.length)
        setTimeout(
          () =>
            document
              .querySelector('[data-testid=output-notices]')
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
          50,
        );
      history.reload();
      // Decided 2026-12-03: from End shift, the same press ends the shift (team notices stay
      // on screen to read).
      if (endAfter && !editing) await endNow(!!res.notices?.length);
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  const day = history.data?.days.find((d) => d.date === date);
  // Decided 2026-11-30: in the person's chosen product sort.
  const list = sortProducts(products.data?.items ?? [], productSort, (p) => ({
    name: p.name,
    sortOrder: p.sortOrder,
    typeName: p.type?.name ?? null,
  }));
  const current = qty[mode] ?? {};
  // Decided 2026-11-29: what teammates logged with this person; counted once, shared equally.
  const fromTeammates = (day?.team ?? []).filter((l) => l.loggedBy !== me?.id);

  return (
    <div className="page">
      <PageHead
        title={t('Output')}
        sub={t('A shift counts on the day it started, so a night shift shows on the day before.')}
      >
        <input
          className="input"
          type="date"
          value={date}
          max={today()}
          onChange={(e) => setDate(e.target.value)}
          aria-label={t('Date')}
        />
      </PageHead>
      <ErrorBox error={products.error ?? history.error ?? err} />
      <PinnedTasks />
      {shiftDay && shiftDay !== today() ? (
        date === shiftDay ? (
          <span className="muted small" data-testid="shift-day-note">
            {t('Logging for your shift that started on {date}.', { date: formatDate(shiftDay) })}
          </span>
        ) : date === today() ? (
          <div className="row wrap between" data-testid="shift-day-note">
            <span className="hint-bad" style={{ marginTop: 0 }}>
              {t('Your shift started on {date}, so its output counts on that day.', {
                date: formatDate(shiftDay),
              })}
            </span>
            <button type="button" className="btn small-btn" onClick={() => setDate(shiftDay)}>
              {t('Log for {date}', { date: formatDate(shiftDay) })}
            </button>
          </div>
        ) : null
      ) : null}
      {endAfter && !saved ? (
        <div className="alert" data-testid="output-before-end">
          {t(
            'Your shift is paused. Enter your output for {date} and press “Save output and end shift”: both are done at once.',
            { date: formatDate(date) },
          )}
        </div>
      ) : null}
      <TeamQuestions onDecided={history.reload} />
      {(teams.data?.items.length ?? 0) > 3 ? (
        // Decided 2026-12-03: with many teams, one dropdown instead of a wall of tabs.
        <label className="field">
          {t('Log for')}
          <Select value={mode} onChange={(e) => setMode(e.target.value)} data-testid="log-for">
            <option value="personal">{t('Just me')}</option>
            {teams.data?.items.map((tm) => (
              <option key={tm.id} value={tm.id}>
                {t('Team {name}', { name: tm.name })}
              </option>
            ))}
          </Select>
        </label>
      ) : (
        <div className="tabs" role="tablist" aria-label={t('Log for')}>
          <button
            role="tab"
            aria-selected={mode === 'personal'}
            className={mode === 'personal' ? 'on' : ''}
            onClick={() => setMode('personal')}
          >
            {t('Just me')}
          </button>
          {teams.data?.items.map((tm) => (
            <button
              key={tm.id}
              role="tab"
              aria-selected={mode === tm.id}
              className={mode === tm.id ? 'on' : ''}
              onClick={() => setMode(tm.id)}
            >
              {t('Team {name}', { name: tm.name })}
            </button>
          ))}
        </div>
      )}
      {mode !== 'personal' ? (
        <p className="muted center small">
          {t('Team numbers are counted once and shared equally: {names}.', {
            names:
              teams.data?.items
                .find((tm) => tm.id === mode)
                ?.members.map((m) => m.name)
                .join(', ') ?? '',
          })}
        </p>
      ) : null}
      {products.loading ? <Loading /> : null}
      {products.data && !list.length ? (
        <Empty>{t('No products are assigned to you yet. Ask your admin.')}</Empty>
      ) : null}
      {list.length ? (
        <div
          id="output-form"
          className={editing ? 'card output-form editing' : 'card output-form'}
          style={{ padding: 8 }}
        >
          <p className="muted small" style={{ margin: '4px 8px 6px' }}>
            {editing
              ? t('Correcting the saved numbers for {date}. Saving replaces them.', {
                  date: formatDate(date),
                })
              : t('Enter what you made since your last save. It is added to the saved numbers.')}
          </p>
          {list.map((p) => (
            <div key={p.id} className="row between output-line">
              <span className="row">
                <img className="thumb" src={p.imageUrl} alt="" />
                {p.name}
                {recipeOf.get(p.id) ? (
                  <Link
                    href={`/app/recipes/${recipeOf.get(p.id)}`}
                    className="pill blue recipe-pill"
                    aria-label={t('Recipe for {name}', { name: p.name })}
                  >
                    <Icon name="recipe" size={14} />
                  </Link>
                ) : null}
              </span>
              <input
                className="input qty"
                type="number"
                min={0}
                inputMode="numeric"
                aria-label={t('{name} made', { name: p.name })}
                placeholder={editing ? '0' : '+'}
                value={current[p.id] || ''}
                onChange={(e) =>
                  setQty({
                    ...qty,
                    [mode]: { ...current, [p.id]: Math.max(0, Number(e.target.value)) },
                  })
                }
              />
            </div>
          ))}
          <div className="row between" style={{ padding: '10px 8px' }}>
            <span>
              {t('Cleaning')} <span className="muted small">({t('minutes')})</span>
            </span>
            <span className="row" style={{ gap: 6 }}>
              <input
                className="input qty"
                type="number"
                min={0}
                max={1440}
                step={5}
                inputMode="numeric"
                placeholder={editing ? '0' : '+'}
                value={cleaning || ''}
                onChange={(e) =>
                  setCleaning(Math.min(1440, Math.max(0, Math.round(Number(e.target.value)))))
                }
                aria-label={t('Cleaning minutes')}
              />
              <span className="muted small">{t('min')}</span>
            </span>
          </div>
        </div>
      ) : null}
      <button
        className="btn big"
        onClick={() => void save()}
        disabled={!list.length || busy || ending}
        data-testid="save-output"
      >
        {busy || ending
          ? t('Saving…')
          : editing
            ? t('Save corrected numbers')
            : endAfter
              ? t('Save output and end shift')
              : t('Save output')}
      </button>
      {/* Only while nothing is entered or saved, so it never wipes real numbers. */}
      {!editing &&
      !Object.values(qty).some((m) => Object.values(m).some((n) => n > 0)) &&
      !fromTeammates.length &&
      !day?.personal.length &&
      !day?.team.length ? (
        <button
          type="button"
          className="btn ghost"
          style={{ alignSelf: 'center' }}
          data-testid="made-nothing"
          onClick={() => void madeNothing()}
        >
          {t('I made nothing')}
        </button>
      ) : null}
      {endAfter && (saved || !card.data?.endNeedsOutput) && !busy && !ending ? (
        <div className="card stack" style={{ gap: 8 }} data-testid="end-after-output">
          <span>{t('Output saved. You can end your shift now.')}</span>
          <ErrorBox error={endErr} />
          <button className="btn big" disabled={ending} onClick={() => void endNow()}>
            {t('End shift now')}
          </button>
        </div>
      ) : null}
      {notices.length ? (
        <div className="alert stack" style={{ gap: 4 }} data-testid="output-notices">
          {notices.map((n) => (
            <span key={`${n.team.id}${n.product.id}`}>
              {n.asked
                ? t(
                    '{name} already logged {n} {product} with you; you entered {yours}. We asked {name} to check which is right.',
                    {
                      name: n.loggedBy.name,
                      n: n.quantity,
                      product: n.product.name,
                      yours: n.yours,
                    },
                  )
                : t('{name} already logged {n} {product} with you. It counts for you too.', {
                    name: n.loggedBy.name,
                    n: n.quantity,
                    product: n.product.name,
                  })}
            </span>
          ))}
        </div>
      ) : null}
      {fromTeammates.length ? (
        <section className="card stack" style={{ gap: 6 }} data-testid="from-teammates">
          <b>{t('Logged with you by teammates')}</b>
          {fromTeammates.map((l) => (
            <span key={`${l.team.id}${l.productId}`} className="row between">
              <span>
                {l.name} <b>{l.quantity}</b>{' '}
                <span className="muted small">
                  ·{' '}
                  {t('by {name}', {
                    name: l.members.find((m) => m.id === l.loggedBy)?.name ?? '',
                  })}
                </span>
              </span>
              <span className="pill">{t('{n} for you', { n: l.creditedQuantity })}</span>
            </span>
          ))}
          <span className="muted small">
            {t('Counted once and shared equally. Do not log these again.')}
          </span>
        </section>
      ) : null}
      <SavedToday
        date={date}
        day={day}
        meId={me?.id}
        editing={editing}
        onEdit={() => {
          setEditing(true);
          // The form is above the saved numbers now: bring it into view to correct them.
          document.getElementById('output-form')?.scrollIntoView({ behavior: 'smooth' });
        }}
        onCancel={() => setEditing(false)}
      />
      {day ? (
        <div className="kpis kpis-small" data-testid="output-summary">
          <div className="kpi">
            <b>{Math.round(day.creditedQuantity * 10) / 10}</b>
            <span>{t('Items credited')}</span>
          </div>
          <div className="kpi">
            <b>{formatMinutes(Math.round(day.expectedMinutes))}</b>
            <span>{t('Expected time')}</span>
          </div>
          <div className="kpi">
            <b>{t('{n} min', { n: day.cleaningMinutes })}</b>
            <span>{t('Cleaning')}</span>
          </div>
        </div>
      ) : null}
      <MyTeams onChange={teams.reload} />
    </div>
  );
}

type Notice = {
  kind: 'already_logged';
  product: { id: string; name: string };
  loggedBy: { id: string; name: string };
  team: { id: string; name: string };
  quantity: number;
  yours: number;
  asked: boolean;
};

/**
 * Decided 2026-11-29: a teammate logged the same cooking with a different number; the person who
 * logged it first keeps their number or takes the teammate's.
 */
function TeamQuestions({ onDecided }: { onDecided: () => void }) {
  const { data, reload } = useApi<{
    items: {
      id: string;
      date: string;
      product: { name: string };
      raisedBy: { name: string };
      loggedQuantity: number;
      quantity: number;
    }[];
  }>('/output/disputes', 60_000);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  if (!data?.items.length) return null;
  async function decide(id: string, decision: 'keep' | 'change') {
    setBusy(true);
    setErr(null);
    try {
      await post(`/output/disputes/${id}/decision`, { decision });
      reload();
      onDecided();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card stack change-box" data-testid="team-questions">
      <ErrorBox error={err} />
      {data.items.map((q) => (
        <div key={q.id} className="stack" style={{ gap: 6 }}>
          <span>
            {t(
              '{name} logged {n} {product} with you on {date}; you logged {logged}. Which is right?',
              {
                name: q.raisedBy.name,
                n: q.quantity,
                product: q.product.name,
                date: formatDate(q.date),
                logged: q.loggedQuantity,
              },
            )}
          </span>
          <div className="row wrap">
            <button className="btn" disabled={busy} onClick={() => void decide(q.id, 'change')}>
              {t('Change to {n}', { n: q.quantity })}
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => void decide(q.id, 'keep')}>
              {t('Keep {n}', { n: q.loggedQuantity })}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

/**
 * Decided 2026-11-26: Output opens on every employee's latest output. Choosing an employee shows
 * their month: what their output brought the organization ("efficiency"). One day for everyone
 * is still one tab away.
 */
function AdminOutput() {
  const [who, setWho] = useState('');
  const [view, setView] = useState<'latest' | 'day'>('latest');
  // Decided 2026-11-28: an employee opens on their output day by day; Efficiency is one tab over.
  const [personView, setPersonView] = useState<'days' | 'efficiency'>('days');
  // Decided 2026-12-06: the admin logs or corrects one person's day.
  const [editDay, setEditDay] = useState<string | null>(null);
  const pick = (id: string, next: 'days' | 'efficiency', day: string | null = null) => {
    setWho(id);
    setPersonView(next);
    setEditDay(day);
    window.scrollTo({ top: 0 });
  };
  const members = useApi<{ items: Schemas['Member'][] }>('/members');
  const employees = (members.data?.items ?? []).filter(
    (m) => m.role === 'employee' && m.status === 'active',
  );
  return (
    <div className="page wide">
      <PageHead
        title={t('Output')}
        sub={t('A shift counts on the day it started, so a night shift shows on the day before.')}
      >
        <Select
          people
          className="input"
          value={who}
          onChange={(e) => {
            setWho(e.target.value);
            setEditDay(null);
          }}
          aria-label={t('Employee')}
        >
          <option value="">{t('All employees')}</option>
          {employees.map((m) => (
            <option key={m.user.id} value={m.user.id}>
              {m.displayName || m.user.name}
            </option>
          ))}
        </Select>
        {who ? (
          <div className="tabs" role="tablist">
            <button
              role="tab"
              aria-selected={personView === 'days'}
              className={personView === 'days' ? 'on' : ''}
              onClick={() => {
                setPersonView('days');
                setEditDay(null);
              }}
            >
              {t('Day by day')}
            </button>
            <button
              role="tab"
              aria-selected={personView === 'efficiency'}
              className={personView === 'efficiency' ? 'on' : ''}
              onClick={() => {
                setPersonView('efficiency');
                setEditDay(null);
              }}
            >
              {t('Efficiency')}
            </button>
          </div>
        ) : null}
        {!who ? (
          <div className="tabs" role="tablist">
            <button
              role="tab"
              aria-selected={view === 'latest'}
              className={view === 'latest' ? 'on' : ''}
              onClick={() => setView('latest')}
            >
              {t('Latest')}
            </button>
            <button
              role="tab"
              aria-selected={view === 'day'}
              className={view === 'day' ? 'on' : ''}
              onClick={() => setView('day')}
            >
              {t('By day')}
            </button>
          </div>
        ) : null}
      </PageHead>
      {who && editDay ? (
        <AdminOutputEditor
          key={`${who}${editDay}`}
          employeeId={who}
          name={(() => {
            const m = members.data?.items.find((x) => x.user.id === who);
            return m ? m.displayName || m.user.name : '';
          })()}
          date={editDay}
          onClose={() => setEditDay(null)}
          onOpenPerson={(id, day) => pick(id, 'days', day)}
        />
      ) : who && personView === 'days' ? (
        <EmployeeDays
          key={who}
          employeeId={who}
          onBack={() => setWho('')}
          onEdit={(day) => {
            setEditDay(day);
            window.scrollTo({ top: 0 });
          }}
        />
      ) : who ? (
        <Efficiency key={who} employeeId={who} onBack={() => setWho('')} />
      ) : view === 'latest' ? (
        <LatestOutput
          onDays={(id) => pick(id, 'days')}
          onEfficiency={(id) => pick(id, 'efficiency')}
          onEdit={(id, day) => pick(id, 'days', day)}
        />
      ) : (
        <DayOutput onEdit={(id, day) => pick(id, 'days', day)} />
      )}
    </div>
  );
}

/** Decided 2026-11-26: each employee's latest day with output, latest first. */
function LatestOutput({
  onDays,
  onEfficiency,
  onEdit,
}: {
  onDays: (id: string) => void;
  onEfficiency: (id: string) => void;
  onEdit: (id: string, date: string) => void;
}) {
  const { data, error, loading, reload } = useApi<Schemas['LatestOutput']>(
    '/dashboard/output-latest',
    60_000,
  );
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <section className="card">
      <h2>{t('Latest output')}</h2>
      {!data.employees.length ? <Empty>{t('No employees yet.')}</Empty> : null}
      <table className="t cards latest-output">
        <thead>
          <tr>
            <th>{t('Name')}</th>
            <th>{t('Last output')}</th>
            <th>{t('Worked')}</th>
            <th>{t('Items')}</th>
            <th>{t('Expected')}</th>
            <th>{t('Cleaning')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.employees
            .filter((e) => e.date)
            .map((e) => (
              <tr key={e.employee.id}>
                <td data-label={t('Name')}>
                  {/* Decided 2026-11-28: the name opens their output day by day. */}
                  <button
                    type="button"
                    className="name-link"
                    onClick={() => onDays(e.employee.id)}
                    aria-label={t('{name}: output day by day', { name: e.employee.name })}
                  >
                    <b>{e.employee.name}</b>
                    {e.employee.title ? (
                      <span className="muted small"> · {e.employee.title}</span>
                    ) : null}
                    <span aria-hidden="true"> ›</span>
                  </button>
                </td>
                <td data-label={t('Last output')}>
                  {e.date ? (
                    <>
                      {formatDate(e.date)}
                      {e.date === data.today ? (
                        <span className="muted small"> · {t('today')}</span>
                      ) : null}
                    </>
                  ) : (
                    <span className="muted small">{t('Nothing in the last 60 days')}</span>
                  )}
                </td>
                <td data-label={t('Worked')}>{e.output ? formatMinutes(e.workedMinutes) : '—'}</td>
                <td data-label={t('Items')}>
                  {e.output ? Math.round(e.output.creditedQuantity * 10) / 10 : '—'}
                </td>
                <td data-label={t('Expected')}>
                  {e.output ? formatMinutes(Math.round(e.output.expectedMinutes)) : '—'}
                </td>
                <td data-label={t('Cleaning')}>
                  {e.output ? t('{n} min', { n: e.output.cleaningMinutes }) : '—'}
                </td>
                <td data-label="">
                  <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    {/* Decided 2026-12-06: correct this day, or log another, for the person. */}
                    <button
                      type="button"
                      className="btn ghost small-btn"
                      onClick={() => onEdit(e.employee.id, e.date ?? today())}
                      data-testid="latest-edit-output"
                    >
                      {t('Edit')}
                    </button>
                    <button
                      type="button"
                      className="btn ghost small-btn"
                      onClick={() => onEfficiency(e.employee.id)}
                    >
                      {t('Efficiency')}
                    </button>
                  </span>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      {/* Decided 2026-11-26: people without recent output on one line, not a card each. */}
      {data.employees.some((e) => !e.date) ? (
        <div className="no-output">
          <span className="muted small">{t('No output in the last 60 days:')}</span>
          {data.employees
            .filter((e) => !e.date)
            .map((e) => (
              <button
                key={e.employee.id}
                type="button"
                className="chip"
                onClick={() => onDays(e.employee.id)}
              >
                {e.employee.name}
              </button>
            ))}
        </div>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-11-26: one employee's month. For each product they made: price minus ingredient
 * cost minus their labor (owners only; others see it before labor), by day, and per hour worked.
 */
function Efficiency({ employeeId, onBack }: { employeeId: string; onBack: () => void }) {
  const { membership } = useSession();
  const owner = membership?.owner === true;
  const [month, setMonth] = useState<string | null>(null);
  // Decided 2026-11-28: day by day first; the month's totals are one tap over.
  const [scope, setScope] = useState<'day' | 'month'>('day');
  const { data, error, loading, reload } = useApi<Schemas['Efficiency']>(
    `/output/efficiency?employee_id=${employeeId}${month ? `&month=${month}` : ''}`,
  );
  const shown = month ?? data?.month ?? null;
  const thisMonth = today().slice(0, 7);
  const money = (n: number | null | undefined) => (n == null ? '—' : won(n));
  const tone = (n: number) => (n < 0 ? 'neg' : 'pos');
  const [moveErr, setMoveErr] = useState<ApiError | null>(null);
  /**
   * Decided 2026-11-29: output on a day without a finished shift, while the day before has hours
   * but no output, is usually a night shift logged the morning after. Offer to move it.
   */
  const moveTarget = (d: Schemas['Efficiency']['days'][number]) => {
    if (d.minutes > 0 || !d.products.length) return null;
    const prev = dayBefore(d.date);
    const before = data?.days.find((x) => x.date === prev);
    return before && before.minutes > 0 && !before.products.length ? prev : null;
  };
  async function moveDay(from: string, to: string) {
    setMoveErr(null);
    const ok = await confirmAction(
      t('Move {name}’s output of {from} to {to}, the day the shift started?', {
        name: data?.employee.name ?? '',
        from: formatDate(from),
        to: formatDate(to),
      }),
      { confirmLabel: t('Move output') },
    );
    if (!ok) return;
    try {
      await post(`/output/${from}/move`, { employeeId, toDate: to });
      reload();
    } catch (e) {
      setMoveErr(e as ApiError);
    }
  }
  // What is missing from the figures, shown above both views.
  const notes =
    data &&
    (!data.labor || data.missing.daysWithoutHours || data.missing.prices || data.missing.costs) ? (
      <>
        {!data.labor ? (
          owner ? (
            <Link className="hint-bad" href="/app/hours">
              {t('Set {name}’s hourly cost in Work hours to include labor.', {
                name: data.employee.name,
              })}
            </Link>
          ) : (
            <span className="muted small">{t('Labor cost is shown to owners only.')}</span>
          )
        ) : null}
        {data.missing.daysWithoutHours ? (
          <span className="hint-bad">
            {t(
              '{n} days have output but no finished shift, so their labor is not counted. End those shifts in Shifts.',
              { n: data.missing.daysWithoutHours },
            )}
          </span>
        ) : null}
        {data.missing.prices ? (
          <span className="hint-bad">
            {t('{n} products have no price and count as ₩0.', { n: data.missing.prices })}
          </span>
        ) : null}
        {data.missing.costs ? (
          <Link className="hint-bad" href="/app/products">
            {t('{n} products have no ingredient cost yet (set it in Products).', {
              n: data.missing.costs,
            })}
          </Link>
        ) : null}
      </>
    ) : null;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="viewbar">
        <button type="button" className="btn ghost small-btn" onClick={onBack}>
          ← {t('All employees')}
        </button>
        <div className="month-switch">
          <button
            className="btn ghost"
            aria-label={t('Previous month')}
            disabled={!shown}
            onClick={() => shown && setMonth(shiftMonth(shown, -1))}
          >
            ‹
          </button>
          <b>{shown ? monthLabel(shown) : '…'}</b>
          <button
            className="btn ghost"
            aria-label={t('Next month')}
            disabled={!shown || shown >= thisMonth}
            onClick={() => shown && setMonth(shiftMonth(shown, 1))}
          >
            ›
          </button>
        </div>
      </div>
      {loading ? <Loading /> : null}
      <ErrorBox error={error} onRetry={reload} />
      <ErrorBox error={moveErr} />
      {data && !loading ? (
        <>
          <div className="tabs" role="tablist" style={{ alignSelf: 'center' }}>
            <button
              role="tab"
              aria-selected={scope === 'day'}
              className={scope === 'day' ? 'on' : ''}
              onClick={() => setScope('day')}
            >
              {t('By day')}
            </button>
            <button
              role="tab"
              aria-selected={scope === 'month'}
              className={scope === 'month' ? 'on' : ''}
              onClick={() => setScope('month')}
            >
              {t('Month')}
            </button>
          </div>
          {notes ? <section className="card eff-notes">{notes}</section> : null}
          {scope === 'day' ? (
            <>
              <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>
                {t('{month}: {amount} in all', {
                  month: monthLabel(data.month),
                  amount: won(data.totals.contribution),
                })}
                {!data.labor ? ` (${t('before labor cost')})` : ''}
              </p>
              {!data.days.length ? <Empty>{t('No output this month.')}</Empty> : null}
              {[...data.days].reverse().map((d) => (
                <section key={d.date} className="card eff-day" data-testid="eff-day">
                  <div className="row between wrap">
                    <h3 className="day-title">
                      {formatDate(d.date)}
                      {d.date === today() ? (
                        <span className="muted small"> · {t('today')}</span>
                      ) : null}
                    </h3>
                    <b className={`eff-day-total ${tone(d.contribution)}`}>{won(d.contribution)}</b>
                  </div>
                  <span className="muted small">
                    {[
                      formatMinutes(d.minutes),
                      t('{n} pieces', { n: d.quantity }),
                      d.perHour != null ? t('{amount}/h', { amount: won(d.perHour) }) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {d.products.length ? (
                    <table className="t eff-lines">
                      <tbody>
                        {d.products.map((p) => (
                          <tr key={p.productId}>
                            <td>{p.name}</td>
                            <td className="qty-col">
                              <b>{p.quantity}</b>
                            </td>
                            <td className="money-col">
                              <span className={tone(p.contribution)}>{won(p.contribution)}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <span className="muted small">{t('Hours without output logged.')}</span>
                  )}
                  <div className="eff-kpis small-kpis">
                    <span>
                      {t('Sales value')} <b>{won(d.revenue)}</b>
                    </span>
                    <span>
                      {t('Ingredients')} <b>−{won(d.ingredientCost)}</b>
                    </span>
                    {data.labor ? (
                      <span>
                        {t('Labor')} <b>−{money(d.laborCost)}</b>
                      </span>
                    ) : null}
                  </div>
                  {d.minutes === 0 && d.products.length ? (
                    moveTarget(d) ? (
                      <div className="stack" style={{ gap: 6 }}>
                        <span className="hint-bad">
                          {t(
                            'No shift started this day, but the shift that started on {date} has no output. It was probably logged the morning after.',
                            { date: formatDate(moveTarget(d)!) },
                          )}
                        </span>
                        <button
                          type="button"
                          className="btn small-btn"
                          onClick={() => void moveDay(d.date, moveTarget(d)!)}
                        >
                          {t('Move output to {date}', { date: formatDate(moveTarget(d)!) })}
                        </button>
                      </div>
                    ) : (
                      <span className="hint-bad">
                        {t('No finished shift this day: hours count once the shift is ended.')}
                      </span>
                    )
                  ) : null}
                </section>
              ))}
            </>
          ) : (
            <>
              <section className="card eff-head">
                <span className="muted">
                  {t('{name} brought in', { name: data.employee.name })}
                  {!data.labor ? ` (${t('before labor cost')})` : ''}
                </span>
                <b className={`eff-big ${tone(data.totals.contribution)}`} data-testid="eff-total">
                  {won(data.totals.contribution)}
                </b>
                <span className="muted small">
                  {data.totals.perHour != null
                    ? t('{amount} per hour · {hours} worked', {
                        amount: won(data.totals.perHour),
                        hours: formatMinutes(data.minutes),
                      })
                    : t('No finished shifts this month.')}
                </span>
                <div className="eff-kpis">
                  <span>
                    {t('Pieces')} <b>{data.totals.quantity}</b>
                  </span>
                  <span>
                    {t('Sales value')} <b>{won(data.totals.revenue)}</b>
                  </span>
                  <span>
                    {t('Ingredients')} <b>−{won(data.totals.ingredientCost)}</b>
                  </span>
                  {data.labor ? (
                    <span>
                      {t('Labor')} <b>−{money(data.totals.laborCost)}</b>
                      {data.hourlyRate != null ? (
                        <span className="muted small">
                          {' '}
                          ({t('{amount}/h', { amount: won(data.hourlyRate) })})
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </div>
              </section>
              <section className="card">
                <h2>{t('By product')}</h2>
                {!data.products.length ? <Empty>{t('No output this month.')}</Empty> : null}
                <table className="t cards">
                  <thead>
                    <tr>
                      <th>{t('Product')}</th>
                      <th>{t('Pieces')}</th>
                      <th>{t('Sales value')}</th>
                      <th>{t('Ingredients')}</th>
                      {data.labor ? <th>{t('Labor')}</th> : null}
                      <th>{t('Result')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.products.map((p) => (
                      <tr key={p.productId}>
                        <td data-label={t('Product')}>
                          <b>{p.name}</b>
                          {p.unitPrice != null ? (
                            <span className="muted small"> · {won(p.unitPrice)}</span>
                          ) : null}
                        </td>
                        <td data-label={t('Pieces')}>{p.quantity}</td>
                        <td data-label={t('Sales value')}>{won(p.revenue)}</td>
                        <td data-label={t('Ingredients')}>−{won(p.ingredientCost)}</td>
                        {data.labor ? <td data-label={t('Labor')}>−{money(p.laborCost)}</td> : null}
                        <td data-label={t('Result')}>
                          <b className={tone(p.contribution)}>{won(p.contribution)}</b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.labor && data.totals.unassignedLabor ? (
                  <span className="muted small">
                    {t('Hours on days without output cost {amount}; they are in the total.', {
                      amount: won(data.totals.unassignedLabor),
                    })}
                  </span>
                ) : null}
              </section>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}

/** DSH-3: who made what on one day, with hours and flags. */
function DayOutput({ onEdit }: { onEdit: (id: string, date: string) => void }) {
  const [date, setDate] = useState(today());
  const { data, error, loading, reload } = useApi<ShiftOutput>(
    `/dashboard/shift-output?date=${date}`,
    60_000,
  );
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="viewbar">
        <input
          className="input"
          type="date"
          value={date}
          max={today()}
          onChange={(e) => setDate(e.target.value)}
          aria-label={t('Date')}
        />
      </div>
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error} onRetry={reload} />
      {data ? (
        <div className="grid2" style={{ alignItems: 'start' }}>
          <section className="card">
            <h2>{t('By employee')}</h2>
            {!data.employees.length ? <Empty>{t('No one worked on this day.')}</Empty> : null}
            <table className="t cards">
              <thead>
                <tr>
                  <th>{t('Name')}</th>
                  <th>{t('Worked')}</th>
                  <th>{t('Items')}</th>
                  <th>{t('Expected')}</th>
                  <th>{t('Cleaning')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.employees.map((e) => (
                  <tr key={e.employee.id}>
                    <td data-label={t('Name')}>
                      <b>{e.employee.name}</b>
                      {e.employee.title ? (
                        <span className="muted small"> · {e.employee.title}</span>
                      ) : null}
                      {e.removedOn ? (
                        <span className="pill warn" style={{ marginLeft: 6 }}>
                          {t('Removed')}
                        </span>
                      ) : null}
                      {e.flags.map((f) => (
                        <div key={f.code}>
                          <Flag>{flagText(f)}</Flag>
                        </div>
                      ))}
                    </td>
                    <td data-label={t('Worked')}>
                      <div className="worked-cell">
                        <span>
                          {formatMinutes(e.workedMinutes)}
                          {e.onShift ? (
                            <span className="pill" style={{ marginLeft: 6 }}>
                              {t('still on shift')}
                            </span>
                          ) : null}
                        </span>
                        {/* Decided 2026-11-26: a shift is counted on the day it started. */}
                        {e.carriedOver ? (
                          <button
                            type="button"
                            className="carried"
                            onClick={() => setDate(e.carriedOver!.startedOn)}
                          >
                            {e.carriedOver.ongoing
                              ? t('Shift from {date} not ended yet', {
                                  date: formatDate(e.carriedOver.startedOn),
                                })
                              : t('Night shift from {date}: {time}, counted on that day', {
                                  date: formatDate(e.carriedOver.startedOn),
                                  time: formatMinutes(e.carriedOver.minutes),
                                })}
                          </button>
                        ) : null}
                      </div>
                    </td>
                    <td data-label={t('Items')}>
                      {Math.round(e.output.creditedQuantity * 10) / 10}
                    </td>
                    <td data-label={t('Expected')}>
                      {formatMinutes(Math.round(e.output.expectedMinutes))}
                    </td>
                    <td data-label={t('Cleaning')}>
                      {t('{n} min', { n: e.output.cleaningMinutes })}
                    </td>
                    <td data-label="">
                      {/* Decided 2026-12-06: log or correct this person's output for the day. */}
                      {!e.removedOn ? (
                        <button
                          type="button"
                          className="btn ghost small-btn"
                          onClick={() => onEdit(e.employee.id, date)}
                          data-testid="day-edit-output"
                        >
                          {e.output.personal.length || e.output.team.length
                            ? t('Edit')
                            : t('Log output')}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card">
            <h2>{t('Products made')}</h2>
            {!data.totals.length ? <Empty>{t('Nothing logged.')}</Empty> : null}
            <table className="t">
              <tbody>
                {/* In the custom product order, as sent (decided 2026-11-30). */}
                {[...data.totals].map((tm) => (
                  <tr key={tm.productId}>
                    <td>{tm.name}</td>
                    <td style={{ textAlign: 'right' }}>
                      <b>{tm.quantity}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <TeamLines data={data} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Decided 2026-11-29: each team's cooking once, with the whole number ("Pilaf 20, Aziz and
 * Bek"); each person's own rows show their equal share.
 */
function TeamLines({ data }: { data: ShiftOutput }) {
  const seen = new Map<
    string,
    { team: string; product: string; quantity: number; members: string[] }
  >();
  for (const e of data.employees) {
    for (const l of e.output?.team ?? []) {
      const key = `${l.team.id}:${l.productId}`;
      if (!seen.has(key))
        seen.set(key, {
          team: l.team.name,
          product: l.name,
          quantity: l.quantity,
          members: l.members.map((m) => m.name),
        });
    }
  }
  if (!seen.size) return null;
  return (
    <section className="card" data-testid="team-lines">
      <h2>{t('By team')}</h2>
      <table className="t">
        <tbody>
          {[...seen.entries()].map(([key, l]) => (
            <tr key={key}>
              <td>
                {l.product}
                <span className="muted small">
                  {' '}
                  · {l.team}: {l.members.join(', ')}
                </span>
              </td>
              <td style={{ textAlign: 'right' }}>
                <b>{l.quantity}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <span className="muted small">
        {t('Counted once; each member is credited an equal share.')}
      </span>
    </section>
  );
}

/** OUT-4, OUT-5: an employee's own saved teams (admins' shared teams appear too, read-only). */
function MyTeams({ onChange }: { onChange: () => void }) {
  const { me } = useSession();
  const teams = useApi<{ items: Team[] }>('/teams');
  const people = useApi<{ items: { id: string; name: string }[] }>('/colleagues');
  const [editing, setEditing] = useState<Team | 'new' | null>(null);
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [err, setErr] = useState<ApiError | null>(null);

  function start(tm: Team | 'new') {
    setEditing(tm);
    setName(tm === 'new' ? '' : tm.name);
    setChosen(
      new Set(tm === 'new' ? [] : tm.members.map((m) => m.id).filter((id) => id !== me?.id)),
    );
  }
  async function save() {
    setErr(null);
    try {
      const memberIds = [...chosen];
      if (editing === 'new') await post('/teams', { name: name.trim(), memberIds });
      else if (editing)
        await patch(
          `/teams/${editing.id}`,
          { name: name.trim(), memberIds },
          { ifMatch: editing.version },
        );
      setEditing(null);
      teams.reload();
      onChange();
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  async function remove(tm: Team) {
    if (
      !(await confirmAction(
        t('Delete team {name}? Output already logged stays.', { name: tm.name }),
        { confirmLabel: t('Delete'), danger: true },
      ))
    )
      return;
    try {
      await del(`/teams/${tm.id}`, { ifMatch: tm.version });
      teams.reload();
      onChange();
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  const others = (people.data?.items ?? []).filter((p) => p.id !== me?.id);

  return (
    <section className="card">
      <div className="row between">
        <h2>{t('My teams')}</h2>
        <button className="btn ghost" onClick={() => start('new')}>
          {t('New team')}
        </button>
      </div>
      <ErrorBox error={teams.error ?? err} />
      {teams.data && !teams.data.items.length && !editing ? (
        <Empty>
          {t('Make a team for people you often work with, then log output for it above.')}
        </Empty>
      ) : null}
      {teams.data?.items.map((tm) => (
        <div key={tm.id} className="row between wrap">
          <span>
            <b>{tm.name}</b>{' '}
            {tm.shared ? <span className="pill blue">{t('From admin')}</span> : null}
            <br />
            <span className="muted small">
              {tm.members
                .map((m) => (m.removed ? t('{name} (removed)', { name: m.name }) : m.name))
                .join(', ')}
            </span>
          </span>
          {!tm.shared ? (
            <span className="row">
              <button className="btn ghost" onClick={() => start(tm)}>
                {t('Edit')}
              </button>
              <button className="btn ghost" onClick={() => remove(tm)}>
                {t('Delete')}
              </button>
            </span>
          ) : null}
        </div>
      ))}
      {editing ? (
        <div className="stack" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <label className="field">
            {t('Team name')}
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </label>
          <span className="muted small">
            {t('You are in the team. Choose who works with you:')}
          </span>
          <div className="row wrap">
            {others.map((p) => (
              <label key={p.id} className="chip">
                <input
                  type="checkbox"
                  checked={chosen.has(p.id)}
                  onChange={(e) => {
                    const n = new Set(chosen);
                    if (e.target.checked) n.add(p.id);
                    else n.delete(p.id);
                    setChosen(n);
                  }}
                />
                {p.name}
              </label>
            ))}
            {/* Removed from the organization: shown so the admin can take them off (2026-11-28). */}
            {(editing && editing !== 'new' && people.data
              ? editing.members.filter(
                  (x) =>
                    x.removed || !new Set((people.data?.items ?? []).map((p) => p.id)).has(x.id),
                )
              : []
            )
              .filter((x) => x.id !== me?.id)
              .map((x) => (
                <label key={x.id} className="chip removed">
                  <input
                    type="checkbox"
                    checked={chosen.has(x.id)}
                    onChange={(e) => {
                      const n = new Set(chosen);
                      if (e.target.checked) n.add(x.id);
                      else n.delete(x.id);
                      setChosen(n);
                    }}
                  />
                  {t('{name} (removed)', { name: x.name })}
                </label>
              ))}
          </div>
          <div className="row">
            <button className="btn" disabled={!name.trim() || !chosen.size} onClick={save}>
              {t('Save team')}
            </button>
            <button className="btn ghost" onClick={() => setEditing(null)}>
              {t('Cancel')}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-11-30: what is already saved for the day, apart from the boxes, so it is clear the
 * save worked and the boxes are free for the next numbers.
 */
function SavedToday({
  date,
  day,
  meId,
  editing,
  onEdit,
  onCancel,
}: {
  date: string;
  day: History['days'][number] | undefined;
  meId: string | undefined;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const mine = [
    ...(day?.personal ?? []).map((l) => ({
      key: `p${l.productId}`,
      name: l.name,
      n: l.quantity,
      team: null as string | null,
    })),
    ...(day?.team ?? [])
      .filter((l) => l.loggedBy === meId)
      .map((l) => ({
        key: `${l.team.id}${l.productId}`,
        name: l.name,
        n: l.quantity,
        team: l.team.name,
      })),
  ];
  if (!mine.length && !day?.cleaningMinutes) return null;
  return (
    <section className="card saved-today" data-testid="saved-today">
      <div className="row between wrap">
        <h2 style={{ margin: 0 }}>✓ {t('Saved for {date}', { date: formatDate(date) })}</h2>
        {editing ? (
          <button type="button" className="btn ghost small-btn" onClick={onCancel}>
            {t('Cancel')}
          </button>
        ) : (
          <button type="button" className="btn ghost small-btn" onClick={onEdit}>
            {t('Correct saved numbers')}
          </button>
        )}
      </div>
      <ul className="saved-lines">
        {mine.map((l) => (
          <li key={l.key}>
            <span>
              {l.name}
              {l.team ? (
                <span className="muted small"> · {t('Team {name}', { name: l.team })}</span>
              ) : null}
            </span>
            <b>{l.n}</b>
          </li>
        ))}
        {day?.cleaningMinutes ? (
          <li>
            <span>{t('Cleaning')}</span>
            <b>{t('{n} min', { n: day.cleaningMinutes })}</b>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
