'use client';

import Link from 'next/link';
import { type FormEvent, type ReactNode, useState } from 'react';
import { MoreMenu } from '../../../components/menu';
import { SourceChip, SourcePicker } from '../../../components/ingredients/source-picker';
import { Empty, ErrorBox, Loading, PageHead } from '../../../components/ui';
import { type ApiError, formatDay, get, patch, post, put, type Schemas } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useApi } from '../../../lib/use-api';
import { t } from '../../../lib/i18n';
import { Flash } from '../../../components/toaster';
import { missingFields } from '../../../lib/ingredient-form';
import { toast } from '../../../lib/toast';
import { Select } from '../../../components/select';

type Ingredient = Schemas['Ingredient'];
type Member = Schemas['Member'];
type IngOrder = Schemas['IngredientOrder'];
interface Price {
  id: string;
  packPrice: number;
  effectiveFrom: string;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const won = (n: number) => `₩${n.toLocaleString('en-US')}`;

type Sort = 'due' | 'name' | 'day' | 'place' | 'price';
/** Decided 2026-11-29: the list's sort orders; "To order first" is the old default. */
function sortIngredients(list: Ingredient[], sort: Sort, today: number): Ingredient[] {
  const byName = (a: Ingredient, b: Ingredient) => a.name.localeCompare(b.name);
  // Days from today, so the next order day comes first; no fixed day last.
  const daysAway = (i: Ingredient) =>
    i.orderSchedule ? (i.orderSchedule.weekday - today + 7) % 7 : 8;
  const place = (i: Ingredient) => i.sources[0]?.name ?? '\uffff';
  return [...list].sort((a, b) => {
    if (sort === 'name') return byName(a, b);
    if (sort === 'day') return daysAway(a) - daysAway(b) || byName(a, b);
    if (sort === 'place') return place(a).localeCompare(place(b)) || byName(a, b);
    if (sort === 'price') return (b.packPrice ?? -1) - (a.packPrice ?? -1) || byName(a, b);
    return Number(b.dueToday) - Number(a.dueToday) || byName(a, b);
  });
}

/** ING-1 to ING-6. A new price applies from now on; past costs keep their price (decision 2026-11-12). */
export default function IngredientsPage() {
  const { admin, me } = useSession();
  const { data, error, loading, reload } = useApi<{ items: Ingredient[] }>('/ingredients');
  // Decided 2026-12-03: the orders not bought yet, so asking again changes the amount instead.
  const asked = useApi<{ items: IngOrder[] }>('/ingredient-orders?status=requested');
  const openOrder = new Map((asked.data?.items ?? []).map((o) => [o.ingredient.id, o]));
  // Decided 2026-11-29: search, filter by place, who orders it and order day, and sort.
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('due');
  const [showFilters, setShowFilters] = useState(false);
  const [places, setPlaces] = useState<Set<string>>(new Set());
  const [who, setWho] = useState('');
  const [day, setDay] = useState('');
  const all = data?.items ?? [];
  const query = q.trim().toLowerCase();
  const people = new Map(all.flatMap((i) => i.responsibleEmployees.map((p) => [p.id, p.name])));
  const placeList = new Map(all.flatMap((i) => i.sources.map((s) => [s.id, s])));
  const today = new Date().getDay();
  const filtered = all.filter(
    (i) =>
      (!query ||
        i.name.toLowerCase().includes(query) ||
        i.sources.some((s) => s.name.toLowerCase().includes(query))) &&
      (!places.size || i.sources.some((s) => places.has(s.id))) &&
      (!who ||
        (who === 'none'
          ? !i.responsibleEmployees.length
          : i.responsibleEmployees.some((p) => p.id === (who === 'me' ? me?.id : who)))) &&
      (!day ||
        (day === 'none'
          ? !i.orderSchedule
          : day === 'today'
            ? i.dueToday
            : i.orderSchedule?.weekday === Number(day))),
  );
  const items = sortIngredients(filtered, sort, today);
  const active = places.size + (who ? 1 : 0) + (day ? 1 : 0);

  return (
    <div className="page">
      <PageHead title={t('Ingredients')} />
      {admin ? <NewIngredient onCreated={reload} /> : null}
      {all.length ? (
        <div className="stack ing-tools" style={{ gap: 8 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <input
              className="input"
              type="search"
              style={{ flex: '1 1 220px', minWidth: 0 }}
              placeholder={t('Search ingredients or places')}
              aria-label={t('Search ingredients or places')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Select
              className="input"
              style={{ width: 'auto', flex: '1 1 auto' }}
              aria-label={t('Sort')}
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
            >
              <option value="due">{t('To order first')}</option>
              <option value="name">{t('A to Z')}</option>
              <option value="day">{t('By order day')}</option>
              <option value="place">{t('By place')}</option>
              <option value="price">{t('Price, highest first')}</option>
            </Select>
            <button
              type="button"
              className={showFilters || active ? 'btn small-btn' : 'btn ghost small-btn'}
              aria-expanded={showFilters}
              onClick={() => setShowFilters(!showFilters)}
            >
              {active ? t('Filter ({n})', { n: active }) : t('Filter')}
            </button>
          </div>
          {showFilters ? (
            <div className="card stack" style={{ gap: 10 }} data-testid="ingredient-filters">
              <div className="row wrap" style={{ gap: 6 }}>
                {[...placeList.values()]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={places.has(s.id)}
                      className={places.has(s.id) ? 'src-filter on' : 'src-filter'}
                      onClick={() => {
                        const next = new Set(places);
                        if (next.has(s.id)) next.delete(s.id);
                        else next.add(s.id);
                        setPlaces(next);
                      }}
                    >
                      <SourceChip s={s} />
                    </button>
                  ))}
              </div>
              <div className="row wrap" style={{ gap: 8 }}>
                <Select
                  people
                  className="input"
                  style={{ width: 'auto' }}
                  aria-label={t('Who orders it')}
                  value={who}
                  onChange={(e) => setWho(e.target.value)}
                >
                  <option value="">{t('Anyone orders it')}</option>
                  <option value="me">{t('I order it')}</option>
                  <option value="none">{t('Nobody orders it yet')}</option>
                  {[...people.entries()]
                    .sort((a, b) => a[1].localeCompare(b[1]))
                    .map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                </Select>
                <Select
                  className="input"
                  style={{ width: 'auto' }}
                  aria-label={t('Order day')}
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                >
                  <option value="">{t('Any order day')}</option>
                  <option value="today">{t('Order today')}</option>
                  {WEEKDAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {t(d)}
                    </option>
                  ))}
                  <option value="none">{t('No fixed day')}</option>
                </Select>
                {active ? (
                  <button
                    type="button"
                    className="btn ghost small-btn"
                    onClick={() => {
                      setPlaces(new Set());
                      setWho('');
                      setDay('');
                    }}
                  >
                    {t('Clear filters')}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          {query || active ? (
            <span className="muted small">
              {t('{n} of {m} ingredients', { n: items.length, m: all.length })}
            </span>
          ) : null}
        </div>
      ) : null}
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error} onRetry={reload} />
      {data && !all.length ? <Empty>{t('No ingredients yet.')}</Empty> : null}
      {all.length && !items.length ? <Empty>{t('No ingredient matches.')}</Empty> : null}
      {items.map((i) => (
        <IngredientCard
          key={i.id}
          ing={i}
          admin={admin}
          asked={openOrder.get(i.id) ?? null}
          onChange={() => {
            reload();
            asked.reload();
          }}
        />
      ))}
    </div>
  );
}

/**
 * Decided 2026-11-28: one quiet card per ingredient: what it is and its price, then Ask to order,
 * Edit (one form for name, source, pack, order day, price and who orders it) and a ⋯ menu with
 * the price history.
 */
function IngredientCard({
  ing,
  admin,
  asked,
  onChange,
}: {
  ing: Ingredient;
  admin: boolean;
  asked: IngOrder | null;
  onChange: () => void;
}) {
  const [mode, setMode] = useState<'none' | 'order' | 'edit' | 'history'>('none');
  const blank = () => ({
    name: ing.name,
    sourceIds: ing.sources.map((s) => s.id),
    packQuantity: ing.packQuantity,
    packUnit: ing.packUnit as string,
    weekday: ing.orderSchedule ? String(ing.orderSchedule.weekday) : '',
    time: ing.orderSchedule?.time ?? '18:00',
    price: ing.packPrice != null ? String(ing.packPrice) : '',
    waste: ing.wasteQuantity ? String(ing.wasteQuantity) : '',
  });
  const [f, setF] = useState(blank);
  const [packs, setPacks] = useState(1);
  const [note, setNote] = useState('');
  const [history, setHistory] = useState<Price[] | null>(null);
  const members = useApi<{ items: Member[] }>(admin && mode === 'edit' ? '/members' : null);
  const initialPeople = () => new Set(ing.responsibleEmployees.map((p) => p.id));
  const [people, setPeople] = useState<Set<string>>(initialPeople);
  const [err, setErr] = useState<ApiError | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, done: string) {
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      await fn();
      setMsg(t(done));
      setMode('none');
      onChange();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  function open(next: typeof mode) {
    setErr(null);
    setMsg(null);
    if (next === 'edit') {
      setF(blank());
      setPeople(initialPeople());
    }
    if (next === 'order') {
      setPacks(asked?.quantity ?? 1);
      setNote(asked?.note ?? '');
    }
    setMode(mode === next ? 'none' : next);
  }

  /** Saves only what changed: the details, the price (from now on) and who orders it. */
  async function saveAll() {
    const schedule = f.weekday === '' ? null : { weekday: Number(f.weekday), time: f.time };
    const wasteValue = f.waste.trim() === '' ? 0 : Number(f.waste);
    const was = ing.orderSchedule ?? null;
    const detailsChanged =
      f.name.trim() !== ing.name ||
      f.sourceIds.join() !== ing.sources.map((s) => s.id).join() ||
      f.packQuantity !== ing.packQuantity ||
      f.packUnit !== ing.packUnit ||
      wasteValue !== ing.wasteQuantity ||
      JSON.stringify(schedule) !==
        JSON.stringify(was ? { weekday: was.weekday, time: was.time } : null);
    const newPrice = f.price.trim() === '' ? null : Math.max(0, Math.round(Number(f.price)));
    const priceChanged = newPrice !== null && newPrice !== ing.packPrice;
    const before = initialPeople();
    const peopleChanged = before.size !== people.size || [...people].some((id) => !before.has(id));
    await run(
      async () => {
        if (detailsChanged) {
          await patch(
            `/ingredients/${ing.id}`,
            {
              name: f.name.trim(),
              sourceIds: f.sourceIds,
              packQuantity: f.packQuantity,
              packUnit: f.packUnit,
              wasteQuantity: wasteValue,
              orderSchedule: schedule,
            },
            { ifMatch: ing.version },
          );
        }
        if (priceChanged) await put(`/ingredients/${ing.id}/price`, { packPrice: newPrice });
        if (peopleChanged) {
          await put(`/ingredients/${ing.id}/responsible`, { employeeIds: [...people] });
        }
      },
      priceChanged ? 'Saved. The new price applies from now on.' : 'Saved.',
    );
  }

  async function showHistory() {
    const r = await get<{ items: Price[] }>(`/ingredients/${ing.id}/prices`).catch(() => null);
    setHistory(r?.items ?? []);
    setMode('history');
  }

  return (
    <section className="card ing-card">
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <h2>{ing.name}</h2>
          <span className="muted small">
            {t('{qty} {unit} per pack', { qty: ing.packQuantity, unit: ing.packUnit })}
            {ing.wasteQuantity
              ? ` (${t('{waste} {unit} thrown away, {usable} {unit} usable', {
                  waste: ing.wasteQuantity,
                  usable: ing.usableQuantity,
                  unit: ing.packUnit,
                })})`
              : ''}
            {ing.orderSchedule
              ? ` · ${t('order {day} by {time}', { day: t(WEEKDAYS[ing.orderSchedule.weekday]), time: ing.orderSchedule.time })}`
              : ''}
          </span>
        </div>
        {ing.packPrice != null ? (
          <b className="ing-price">
            {won(ing.packPrice)}
            <span className="muted small"> / {t('pack')}</span>
          </b>
        ) : null}
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        {ing.sources.map((s) => (
          <SourceChip key={s.id} s={s} />
        ))}
        {ing.dueToday ? <span className="pill warn">{t('Order today')}</span> : null}
        {ing.isMyResponsibility ? <span className="pill blue">{t('You order this')}</span> : null}
        {asked ? (
          <Link
            className="pill warn"
            href={`/app/ingredient-orders#io-${asked.id}`}
            data-testid="ing-asked"
          >
            {t('Asked: {n} packs, not bought yet', { n: asked.quantity })}
          </Link>
        ) : null}
        <span className="muted small">
          {t('Ordered by: {names}', {
            names: ing.responsibleEmployees.map((p) => p.name).join(', ') || t('nobody yet'),
          })}
        </span>
      </div>
      <ErrorBox error={err} />
      <Flash msg={msg} />
      <div className="row ing-actions">
        <button className="btn" onClick={() => open('order')}>
          {asked ? t('Change amount') : t('Ask to order')}
        </button>
        {admin ? (
          <button
            className="btn ghost"
            onClick={() => open('edit')}
            aria-expanded={mode === 'edit'}
          >
            {t('Edit')}
          </button>
        ) : null}
        {ing.packPrice != null ? (
          <MoreMenu
            label={t('More for {name}', { name: ing.name })}
            items={[{ label: t('Price history'), onSelect: () => void showHistory() }]}
          />
        ) : null}
      </div>
      {mode === 'order' ? (
        <div className="row wrap">
          <input
            className="input qty"
            type="number"
            min={1}
            value={packs}
            onChange={(e) => setPacks(Math.max(1, Number(e.target.value)))}
            aria-label={t('Packs')}
          />
          <span>{t('packs')}</span>
          <input
            className="input"
            placeholder={t('Note (optional)')}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            style={{ flex: 1, minWidth: 160 }}
          />
          <button
            className="btn"
            disabled={
              busy ||
              (asked !== null && packs === asked.quantity && note.trim() === (asked.note ?? ''))
            }
            onClick={() =>
              asked
                ? run(
                    () =>
                      patch(`/ingredient-orders/${asked.id}`, {
                        quantity: packs,
                        note: note.trim() || null,
                      }),
                    'Amount changed.',
                  )
                : run(
                    () =>
                      post('/ingredient-orders', {
                        ingredientId: ing.id,
                        quantity: packs,
                        ...(note.trim() ? { note: note.trim() } : {}),
                      }),
                    'Sent to the admins.',
                  )
            }
          >
            {asked ? t('Save') : t('Send')}
          </button>
        </div>
      ) : null}
      {mode === 'edit' ? (
        <form
          className="stack ing-edit"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void saveAll();
          }}
        >
          <div className="grid2">
            <label className="field">
              <Required>{t('Name')}</Required>
              <input
                value={f.name}
                maxLength={120}
                onChange={(e) => setF({ ...f, name: e.target.value })}
              />
            </label>
            <div className="field">
              <Required>{t('Where it is bought')}</Required>
              <SourcePicker
                value={f.sourceIds}
                onChange={(sourceIds) => setF({ ...f, sourceIds })}
                canManage={admin}
              />
            </div>
            <label className="field">
              <Required>{t('Pack size')}</Required>
              <span className="row" style={{ gap: 6 }}>
                <input
                  type="number"
                  min={0.001}
                  step="any"
                  value={f.packQuantity}
                  onChange={(e) => setF({ ...f, packQuantity: Number(e.target.value) })}
                  style={{ minWidth: 0 }}
                />
                <Select
                  value={f.packUnit}
                  onChange={(e) => setF({ ...f, packUnit: e.target.value })}
                  aria-label={t('Unit')}
                  style={{ width: 'auto' }}
                >
                  {['g', 'kg', 'pc', 'L', 'mL'].map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </Select>
              </span>
            </label>
            <WasteField
              value={f.waste}
              unit={f.packUnit}
              pack={f.packQuantity}
              onChange={(waste) => setF({ ...f, waste })}
            />
            <label className="field">
              {t('Price per pack (won)')}
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                placeholder={t('Set later')}
                value={f.price}
                onChange={(e) => setF({ ...f, price: e.target.value })}
              />
              <span className="muted small">{t('A new price applies from now on.')}</span>
            </label>
            <label className="field">
              {t('Order day')}
              <Select value={f.weekday} onChange={(e) => setF({ ...f, weekday: e.target.value })}>
                <option value="">{t('No fixed day')}</option>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {t(d)}
                  </option>
                ))}
              </Select>
            </label>
            {f.weekday !== '' ? (
              <label className="field">
                {t('Order by')}
                <input
                  type="time"
                  value={f.time}
                  onChange={(e) => setF({ ...f, time: e.target.value })}
                />
              </label>
            ) : null}
          </div>
          <div className="field">
            {t('Who orders it')}
            <div className="row wrap">
              {(members.data?.items ?? [])
                .filter((m) => m.role === 'employee' && m.status === 'active')
                .map((m) => (
                  <label key={m.user.id} className="chip">
                    <input
                      type="checkbox"
                      checked={people.has(m.user.id)}
                      onChange={(e) => {
                        const n = new Set(people);
                        if (e.target.checked) n.add(m.user.id);
                        else n.delete(m.user.id);
                        setPeople(n);
                      }}
                    />
                    {m.displayName || m.user.name}
                  </label>
                ))}
            </div>
          </div>
          <StillNeeded fields={missingFields(f)} />
          <div className="row">
            <button className="btn" disabled={busy || missingFields(f).length > 0}>
              {t('Save')}
            </button>
            <button type="button" className="btn ghost" onClick={() => setMode('none')}>
              {t('Cancel')}
            </button>
          </div>
        </form>
      ) : null}
      {mode === 'history' && history ? (
        <div className="stack" style={{ gap: 6 }}>
          <div className="row between">
            <b>{t('Price history')}</b>
            <button
              type="button"
              className="btn ghost small-btn"
              onClick={() => setMode('none')}
              aria-label={t('Close the list')}
            >
              ✕
            </button>
          </div>
          <table className="t">
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td>{formatDay(h.effectiveFrom)}</td>
                  <td style={{ textAlign: 'right' }}>{won(h.packPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

/** A field that must be filled: a star after its name (the browser says "required" too). */
function Required({ children }: { children: ReactNode }) {
  return (
    <span>
      {children}
      <span className="required" aria-hidden>
        {' *'}
      </span>
    </span>
  );
}

/** Issue 145: why the button below is off, by the names of the fields still empty. */
function StillNeeded({ fields }: { fields: string[] }) {
  return (
    <p className="muted small" role="status" style={{ margin: 0 }} data-testid="still-needed">
      {fields.length
        ? t('Still needed: {fields}', { fields: fields.map((k) => t(k)).join(', ') })
        : null}
    </p>
  );
}

const EMPTY = {
  name: '',
  sourceIds: [] as string[],
  packQuantity: 1,
  packUnit: 'kg',
  packPrice: 0,
  waste: '',
  weekday: '',
  time: '18:00',
};

function NewIngredient({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErr(null);
    setBusy(true);
    try {
      await post('/ingredients', {
        name: f.name.trim(),
        sourceIds: f.sourceIds,
        packQuantity: f.packQuantity,
        packUnit: f.packUnit,
        packPrice: f.packPrice,
        ...(f.waste.trim() ? { wasteQuantity: Number(f.waste) } : {}),
        orderSchedule: f.weekday === '' ? null : { weekday: Number(f.weekday), time: f.time },
      });
      // Decided 2026-11-30: a clear "added" message, and the form stays open and empty for the
      // next ingredient (Cancel closes it).
      toast.ok(t('Ingredient added'), f.name.trim());
      setF(EMPTY);
      onCreated();
      setTimeout(() => document.getElementById('new-ingredient-name')?.focus(), 50);
    } catch (e2) {
      setErr(e2 as ApiError);
    } finally {
      setBusy(false);
    }
  }
  if (!open)
    return (
      <button
        className="btn"
        style={{ alignSelf: 'center' }}
        onClick={() => {
          setF(EMPTY);
          setErr(null);
          setOpen(true);
        }}
      >
        {t('New ingredient')}
      </button>
    );
  return (
    <form className="card" onSubmit={submit}>
      <h2>{t('New ingredient')}</h2>
      <ErrorBox error={err} />
      <div className="grid2">
        <label className="field">
          <Required>{t('Name')}</Required>
          <input
            id="new-ingredient-name"
            required
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </label>
        <div className="field">
          <Required>{t('Where it is bought')}</Required>
          <SourcePicker
            value={f.sourceIds}
            onChange={(sourceIds) => setF({ ...f, sourceIds })}
            canManage
          />
        </div>
        <label className="field">
          <Required>{t('Pack size')}</Required>
          <input
            type="number"
            min={0.001}
            step="any"
            required
            value={f.packQuantity}
            onChange={(e) => setF({ ...f, packQuantity: Number(e.target.value) })}
          />
        </label>
        <label className="field">
          {t('Unit')}
          <Select value={f.packUnit} onChange={(e) => setF({ ...f, packUnit: e.target.value })}>
            {['g', 'kg', 'pc', 'L', 'mL'].map((u) => (
              <option key={u}>{u}</option>
            ))}
          </Select>
        </label>
        <WasteField
          value={f.waste}
          unit={f.packUnit}
          pack={f.packQuantity}
          onChange={(waste) => setF({ ...f, waste })}
        />
        <label className="field">
          {t('Price per pack (won)')}
          <input
            type="number"
            min={0}
            step={1}
            value={f.packPrice || ''}
            placeholder="0"
            onChange={(e) => setF({ ...f, packPrice: Number(e.target.value) })}
          />
        </label>
        <label className="field">
          {t('Order day')}
          <Select value={f.weekday} onChange={(e) => setF({ ...f, weekday: e.target.value })}>
            <option value="">{t('No fixed day')}</option>
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i}>
                {t(d)}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <StillNeeded fields={missingFields(f)} />
      <div className="row">
        <button className="btn" disabled={busy || missingFields(f).length > 0}>
          {busy ? t('Saving…') : t('Add ingredient')}
        </button>
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
          {t('Close')}
        </button>
      </div>
    </form>
  );
}

/**
 * Decided 2026-11-28: how much of one pack is thrown away (peel, trimmings), e.g. 4 kg of a 20 kg
 * sack of potatoes. Product costs use what is left.
 */
function WasteField({
  value,
  unit,
  pack,
  onChange,
}: {
  value: string;
  unit: string;
  pack: number;
  onChange: (v: string) => void;
}) {
  const waste = Number(value) || 0;
  const usable = Math.round((pack - waste) * 1000) / 1000;
  return (
    <label className="field">
      {t('Thrown away per pack ({unit})', { unit })}
      <input
        type="number"
        min={0}
        step="any"
        inputMode="decimal"
        placeholder={t('e.g. peel, trimmings: 0 if none')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {waste > 0 ? (
        waste >= pack ? (
          <span className="hint-bad">{t('Must be less than the pack.')}</span>
        ) : (
          <span className="muted small">
            {t('{usable} {unit} of each pack can be used; costs use that.', { usable, unit })}
          </span>
        )
      ) : null}
    </label>
  );
}
