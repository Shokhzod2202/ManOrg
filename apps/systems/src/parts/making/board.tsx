import { useEffect, useMemo, useState } from 'react';
import {
  api,
  Card,
  Choice,
  db,
  Empty,
  ErrorNote,
  everyWhileInFront,
  good,
  Loaded,
  messageOf,
  Muted,
  t,
  useLoad,
} from '@manorg/app-native';
import { useAgain } from '../../lib/again';
import { recentDay } from '../../lib/days';
import { useOrg, useSession } from '../../lib/session';
import { type BoardView, boardOf, type DueNext } from '../../shared';
import { Chips } from '../chips';
import { CorrectOrder } from './correct';
import { OrderValue } from './value';
import { ProductTable, ProductTiles, StoreTable } from './views';

const WHO = 'orders.who';
interface Member {
  role: string;
  status: string;
  displayName: string | null;
  user: { id: string; name: string };
}

/**
 * What a producer makes next: the orders whose delivery comes next, so the list does not change at
 * midnight, or one chosen day. A tap marks a product made for everyone who looks at the board.
 */
export function OrdersBoard({
  date = null,
  onDays,
}: {
  /** One delivery day; null is the orders due next. */
  date?: string | null;
  /** The delivery days on the board, once known. */
  onDays?: (days: string[]) => void;
}) {
  const { me, reloadMe } = useSession();
  const admin = useOrg().role === 'admin';
  // Everything, or one person's products; staff can choose only their own.
  const [who, setWho] = useState(() => db.get(WHO) ?? 'all');
  const [store, setStore] = useState('');
  const [view, setView] = useState<BoardView>(me?.preferences?.ordersView ?? 'products');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<string | null>(null);
  const members = useLoad<{ items: Member[] }>(admin ? '/members' : null);
  const people = (members.data?.items ?? [])
    .filter((m) => m.role === 'employee' && m.status === 'active')
    .map((m) => ({ id: m.user.id, label: m.displayName || m.user.name }));
  const person =
    who === 'all'
      ? null
      : admin
        ? // Left the organization since: everything again.
          members.data && !people.some((p) => p.id === who)
          ? null
          : who
        : (me?.id ?? null);
  const base = person ? `/employees/${person}/orders/due-next` : '/orders/due-next';
  const state = useLoad<DueNext>(date ? `${base}?date=${date}` : base);
  const reload = state.reload;
  useAgain(reload);
  useEffect(() => everyWhileInFront(30_000, () => void reload()), [reload]);

  const sort = me?.preferences?.productSort ?? 'custom';
  const data = state.data;
  const board = useMemo(() => (data ? boardOf(data, store, sort) : null), [data, store, sort]);
  const days = data ? [...new Set(data.orders.map((o) => o.deliveryDate))].sort().join(',') : null;
  useEffect(() => {
    if (days !== null) onDays?.(days ? days.split(',') : []);
  }, [days, onDays]);

  const look = (v: BoardView) => {
    setView(v);
    void api
      .patch('/me', { preferences: { ordersView: v } }, { org: null })
      .then(reloadMe)
      .catch(() => undefined);
  };
  const made = async (productId: string, yes: boolean, contractorId?: string) => {
    setBusy(`${productId}:${contractorId ?? ''}`);
    setError(null);
    try {
      await api.post('/orders/due-next/made', {
        productId,
        made: yes,
        ...(contractorId ? { contractorId } : {}),
        ...(date ? { date } : {}),
      });
      good();
      await reload();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  };
  const pick = (id: string) => {
    setWho(id);
    db.set(WHO, id === 'all' ? null : id);
  };
  const shown = board && {
    board,
    onMade: (p: string, y: boolean, c?: string) => void made(p, y, c),
    busy,
    onCorrect: admin ? setCorrecting : undefined,
  };
  return (
    <>
      {admin ? (
        people.length ? (
          <Chips
            slide
            items={[{ id: 'all', label: t('All products') }, ...people]}
            on={[person ?? 'all']}
            onPress={pick}
          />
        ) : null
      ) : (
        <Choice
          label={t('Whose products')}
          value={person ? 'mine' : 'all'}
          onChange={(v) => pick(v === 'mine' ? (me?.id ?? 'all') : 'all')}
          options={[
            { id: 'all', label: t('All') },
            { id: 'mine', label: t('Mine') },
          ]}
        />
      )}
      {board && (board.contractors.length > 1 || board.picked) ? (
        <Chips
          slide
          items={[
            { id: '', label: t('All stores') },
            ...board.contractors.map((c) => ({ id: c.id, label: c.name })),
          ]}
          on={[board.picked]}
          onPress={setStore}
        />
      ) : null}
      <Choice
        label={t('View')}
        value={view}
        onChange={look}
        options={[
          { id: 'products', label: t('Products') },
          { id: 'list', label: t('List') },
          { id: 'matrix', label: t('Matrix') },
        ]}
      />
      <ErrorNote error={error} />
      <Loaded state={state}>
        {() =>
          !shown || !board?.orders.length ? (
            <Card testID="board-empty">
              <Empty>
                {date
                  ? t('No orders for {date}.', { date: recentDay(date) })
                  : t('No orders are due next. New orders appear here as stores place them.')}
              </Empty>
            </Card>
          ) : (
            <>
              <Muted testID="board-sum">
                {date ? '' : `${board.dates.map(recentDay).join(', ')} · `}
                {t('{orders} stores · {units} items · {done}/{total} made', {
                  orders: board.orders.length,
                  units: board.units,
                  done: board.done,
                  total: board.totals.length,
                })}
              </Muted>
              {view === 'products' ? (
                <ProductTiles {...shown} />
              ) : view === 'list' ? (
                <StoreTable {...shown} />
              ) : (
                <ProductTable {...shown} />
              )}
              <OrderValue
                data={state.data!}
                board={board}
                date={date}
                whose={person ? (people.find((p) => p.id === person)?.label ?? '') : null}
              />
            </>
          )
        }
      </Loaded>
      <CorrectOrder
        orderId={correcting}
        onClose={() => setCorrecting(null)}
        onSaved={() => {
          setCorrecting(null);
          void reload();
        }}
      />
    </>
  );
}
