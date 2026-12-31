import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, useAction, useLoad } from '@manorg/app-native';
import { keyOf, type OwnUnit } from '../shared';
import { seoulDate } from './days';
import type { Supplier } from './suppliers';
import {
  type Draft,
  DRAFTS,
  keepOrder,
  keptOrders,
  type KeptOrder,
  type Named,
  truckChanged,
} from './truck';

type Qty = Record<string, number>;
type Units = Record<string, OwnUnit>;
export const linesOf = (qty: Qty): [string, number][] =>
  Object.entries(qty).filter(([, n]) => n > 0);

/** The lines as one string, with what each counts, to tell whether they changed. */
export const draftKey = (qty: Qty, units: Units = {}): string =>
  keyOf(qty) +
  linesOf(qty)
    .flatMap(([id]) => (units[id] ? [`${id} ${units[id]}`] : []))
    .sort()
    .join();

/** The delivery day an order opens on: the saved one while it is still possible, else the next. */
export function openingDay(
  s: Supplier,
  saved: string | null | undefined,
  today: string,
  next: string,
) {
  if (s.organization.type !== 'distributor') return saved && saved >= today ? saved : next;
  const open = s.nextDeliveryDays.filter((d) => d.open);
  return open.some((d) => d.date === saved) ? saved! : (open[0]?.date ?? '');
}

/**
 * Whom an order is for. `manual`: one of the store's own Manual suppliers, whose lines hold items
 * of its list, in boxes or pieces. `day` is the day it opens on, given the saved one.
 */
export interface OrderFor {
  id: string;
  name: string;
  manual?: boolean;
  day: (saved: string | null | undefined) => string;
}
export const useOrderDraft = (s: Supplier) =>
  useDraft({
    id: s.organization.id,
    name: s.organization.name,
    day: (saved) => openingDay(s, saved, seoulDate(), seoulDate(1)),
  });

/**
 * The order being built for one supplier. It opens with what is on the truck, or with what this
 * phone kept when that never reached the truck. Every change is kept on the phone, so nothing is
 * lost without a signal or when the app closes; the truck gets it when the person saves.
 */
export function useDraft(of: OrderFor) {
  const { id, name, manual } = of;
  const day = useRef(of.day);
  day.current = of.day;
  const [qty, setQty] = useState<Qty>({});
  const [units, setUnits] = useState<Units>({});
  const [names, setNames] = useState<Record<string, Named>>({});
  const [date, setDateOnly] = useState(() => of.day(null));
  const [draftId, setDraftId] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState(draftKey({}));
  const [ready, setReady] = useState(false);
  const act = useAction();
  const drafts = useLoad<{ items: Draft[] }>(DRAFTS);
  const settled = drafts.data !== null || drafts.error !== null;

  // Opened once: the truck's answer, or its saved copy, then what this phone still kept.
  const opened = useRef(false);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    // While loading, the data may still be an older copy.
    if (opened.current || !settled || drafts.loading) return;
    opened.current = true;
    void keptOrders().then((all) => {
      const d = drafts.data?.items.find((x) => x.supplier.id === id);
      const kept: KeptOrder | undefined = all[id];
      const onTruck = Object.fromEntries(d?.lines.map((l) => [l.productId, l.quantity]) ?? []);
      setDraftId(d?.id ?? null);
      const unitsOnTruck: Units = Object.fromEntries(
        d?.lines.flatMap((l) => (l.unit ? [[l.productId, l.unit]] : [])) ?? [],
      );
      setSavedKey(draftKey(onTruck, unitsOnTruck));
      setQty(kept?.qty ?? onTruck);
      setUnits(kept ? (kept.units ?? {}) : unitsOnTruck);
      setNames(
        kept?.names ??
          Object.fromEntries(
            d?.lines.map((l) => [l.productId, { name: l.name, yourPrice: l.unitPrice }]) ?? [],
          ),
      );
      setDateOnly(day.current(kept?.date ?? d?.deliveryDate));
      setReady(true);
    });
  }, [settled, drafts.loading, drafts.data, id, reads]);

  /** Read again after another page was open, where the order may have been changed or discarded. */
  const { reload } = drafts;
  const reopen = useCallback(() => {
    if (!opened.current) return;
    void reload().then(() => {
      opened.current = false;
      setReads((n) => n + 1);
    });
  }, [reload]);

  const dirty = ready && draftKey(qty, units) !== savedKey;
  const lines = useMemo(() => linesOf(qty), [qty]);
  const total = lines.reduce((s, [p, n]) => s + (names[p]?.yourPrice ?? 0) * n, 0);

  const kept = useMemo<KeptOrder>(
    () => ({
      supplier: { id, name, ...(manual ? { manual } : {}) },
      qty,
      ...(manual ? { units } : {}),
      names,
      date,
    }),
    [id, name, manual, qty, units, names, date],
  );
  useEffect(() => {
    if (!ready) return;
    const h = setTimeout(() => void keepOrder(id, dirty ? kept : null), 300);
    return () => clearTimeout(h);
  }, [ready, dirty, kept, id]);

  /** Sets lines in items; a box is counted as its items. */
  const set = useCallback((add: { item: Named & { id: string }; n: number; unit?: OwnUnit }[]) => {
    if (add.some((a) => a.unit))
      setUnits((was) => ({
        ...was,
        ...Object.fromEntries(add.flatMap(({ item, unit }) => (unit ? [[item.id, unit]] : []))),
      }));
    setNames((was) => ({
      ...was,
      ...Object.fromEntries(
        add.map(({ item: i }) => [
          i.id,
          { name: i.name, yourPrice: i.yourPrice, caseQuantity: i.caseQuantity },
        ]),
      ),
    }));
    setQty((was) => ({
      ...was,
      ...Object.fromEntries(add.map(({ item, n }) => [item.id, Math.max(0, Math.floor(n))])),
    }));
  }, []);

  /** What a line counts, also before it has a quantity. */
  const setUnit = useCallback(
    (item: string, unit: OwnUnit) => setUnits((was) => ({ ...was, [item]: unit })),
    [],
  );

  /** On the truck; "phone" when there is no signal and the phone keeps it instead. */
  const save = useCallback(async (): Promise<'truck' | 'phone' | null> => {
    const body = {
      lines: linesOf(qty).map(([productId, quantity]) => ({
        productId,
        quantity,
        name: names[productId]?.name ?? '?',
        unitPrice: names[productId]?.yourPrice ?? null,
        ...(manual && units[productId] ? { unit: units[productId] } : {}),
      })),
      deliveryDate: date || null,
    };
    const r = await act.run(async () => {
      try {
        const saved = await api.put<{ draft: Draft | null }>(`${DRAFTS}/${id}`, body);
        await keepOrder(id, null);
        setDraftId(saved.draft?.id ?? null);
        setSavedKey(draftKey(qty, units));
        truckChanged();
        return 'truck' as const;
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 0) throw e;
        await keepOrder(id, kept);
        return 'phone' as const;
      }
    });
    return r ?? null;
  }, [act, qty, units, names, date, id, manual, kept]);

  /** Emptied, and off the truck. */
  const clear = useCallback(
    async (reason: 'discarded' | 'placed'): Promise<boolean> => {
      if (draftId) {
        const call = () => api.post(`${DRAFTS}/${draftId}/discard`, { reason });
        // A placed order stays placed even when this last step fails.
        const ok =
          reason === 'placed'
            ? await call().then(
                () => true,
                () => true,
              )
            : await act.run(() => call().then(() => true));
        if (!ok) return false;
        truckChanged();
      }
      await keepOrder(id, null);
      setDraftId(null);
      setQty({});
      setUnits({});
      setSavedKey(draftKey({}));
      return true;
    },
    [act, draftId, id],
  );

  return {
    ready,
    qty,
    units,
    setUnit,
    names,
    date,
    setDate: setDateOnly,
    lines,
    total,
    dirty,
    set,
    save,
    clear,
    reopen,
    busy: act.busy,
    error: act.error,
  };
}
export type OrderDraft = ReturnType<typeof useOrderDraft>;
