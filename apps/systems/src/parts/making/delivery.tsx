import { useState } from 'react';
import { RefreshControl, Switch, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  Empty,
  ErrorNote,
  good,
  H1,
  H2,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Page,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { dayText, seoulDate, seoulTime } from '../../lib/days';
import { useOrg } from '../../lib/session';
import { DELIVERY_STAGE, type DeliveryRow, type DueNext } from '../../shared';
import { QtyLine } from '../invoices/bits';
import { AskCorrection, PendingCorrection } from '../invoices/corrections';
import { PickSheet } from '../pick-item';
import { TimeField } from '../time-field';

export interface DeliveryContractor {
  contractor: { id: string; name: string };
  approxTime: { start: string; end: string } | null;
  storeApproval: boolean;
}
interface Delivery extends DeliveryRow {
  lines: (DeliveryRow['lines'][number] & { orderedQuantity: number; isUnordered: boolean })[];
  window: { start?: string; end?: string } | null;
}

/** One store's delivery on one day: what was ordered, what was really delivered. */
export function OneDelivery({
  id,
  date,
  bottom,
}: {
  id: string;
  /** Null is the store's next delivery. */
  date: string | null;
  bottom: number;
}) {
  const due = useLoad<DueNext>(date ? null : '/orders/due-next');
  const mine = due.data?.orders.find((o) => o.contractor.id === id) ?? due.data?.orders[0];
  const day = date ?? (due.data || due.error ? (mine?.deliveryDate ?? seoulDate()) : null);
  const state = useLoad<Delivery>(day ? `/deliveries/${id}/${day}` : null);
  const [asking, setAsking] = useState(false);
  const admin = useOrg().role === 'admin';
  const reload = () => {
    setAsking(false);
    void state.reload();
  };
  return (
    <Page
      bottom={bottom}
      testID="delivery"
      refresh={<RefreshControl refreshing={false} onRefresh={reload} />}
    >
      <Loaded state={state}>
        {(d) => {
          const [label, tone] = DELIVERY_STAGE[d.status] ?? [d.status, 'grey'];
          const open = d.status === 'not_started' || d.status === 'draft';
          return (
            <>
              <Row between style={{ alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}>
                  <H1>{d.contractor.name}</H1>
                  <Muted>
                    {[
                      dayText(d.deliveryDate),
                      d.window?.start && d.window.end
                        ? `${seoulTime(d.window.start)}–${seoulTime(d.window.end)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Muted>
                </View>
                <Pill kind={tone} label={t(label)} />
              </Row>
              {/* A correction comes first, so it is found without scrolling. */}
              <PendingCorrection d={d} onDone={reload} />
              {admin && d.id && (d.status === 'completed' || d.status === 'confirmed') ? (
                asking ? (
                  <Card>
                    <AskCorrection d={d} onDone={reload} />
                  </Card>
                ) : (
                  <Btn
                    kind="ghost"
                    icon="edit"
                    label={t('Ask for a correction')}
                    onPress={() => setAsking(true)}
                    testID="ask-correction-open"
                  />
                )
              ) : null}
              {open ? (
                <Record key={`${d.id} ${day}`} d={d} store={id} onDone={reload} />
              ) : asking ? null : (
                <Recorded d={d} />
              )}
              {admin ? <StoreDelivery id={id} name={d.contractor.name} /> : null}
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

const Diff = ({ n }: { n: number }) =>
  n ? <Pill kind="warn" label={n > 0 ? `+${n}` : `−${-n}`} /> : null;

/** Recorded already: ordered and delivered side by side. */
function Recorded({ d }: { d: Delivery }) {
  if (!d.lines.length)
    return (
      <Card>
        <Empty>{t('No order for this day.')}</Empty>
      </Card>
    );
  return (
    <List testID="delivery-lines">
      {d.lines.map((l, i) => (
        <ListRow key={l.productId} first={!i}>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt w={600}>{l.productName}</Txt>
            <Muted>
              {l.isUnordered ? t('Not ordered') : t('Ordered {n}', { n: l.orderedQuantity })}
            </Muted>
          </View>
          <Diff n={l.deliveredQuantity - l.orderedQuantity} />
          <Txt w={800} size={17}>
            {l.deliveredQuantity}
          </Txt>
        </ListRow>
      ))}
    </List>
  );
}

/** Not finished yet: the numbers start at what was ordered and are set to what was delivered. */
function Record({ d, store, onDone }: { d: Delivery; store: string; onDone: () => void }) {
  const [rows, setRows] = useState(() =>
    d.lines.map((l) => ({
      id: l.productId,
      name: l.productName,
      ordered: l.isUnordered ? null : l.orderedQuantity,
      n: l.deliveredQuantity,
    })),
  );
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<'draft' | 'done' | null>(null);
  const products = useLoad<{ items: { id: string; name: string }[] }>('/products');
  const act = useAction();
  const others = (products.data?.items ?? []).filter((p) => !rows.some((r) => r.id === p.id));
  const save = async (finish: boolean) => {
    setBusy(finish ? 'done' : 'draft');
    const ok = await act.run(async () => {
      const saved = await api.put<Delivery>(`/deliveries/${store}/${d.deliveryDate}`, {
        lines: rows.map((r) => ({ productId: r.id, deliveredQuantity: r.n })),
      });
      if (finish) await api.post(`/deliveries/${saved.id}/complete`);
      return true;
    });
    setBusy(null);
    if (!ok) return;
    good();
    onDone();
  };
  return (
    <Card testID="delivery-record">
      <H2>{t('Delivered')}</H2>
      {rows.length ? null : <Muted>{t('No order for this day.')}</Muted>}
      {rows.map((r) => (
        <QtyLine
          key={r.id}
          name={r.name}
          sub={r.ordered === null ? t('Not ordered') : t('Ordered {n}', { n: r.ordered })}
          pill={
            r.ordered !== null && r.n !== r.ordered
              ? r.n > r.ordered
                ? `+${r.n - r.ordered}`
                : `−${r.ordered - r.n}`
              : undefined
          }
          value={r.n}
          onChange={(n) => setRows((all) => all.map((x) => (x.id === r.id ? { ...x, n } : x)))}
          testID="delivery-line"
        />
      ))}
      {others.length ? (
        <Btn
          kind="ghost"
          icon="plus"
          label={t('Add a product')}
          onPress={() => setAdding(true)}
          testID="delivery-add"
        />
      ) : null}
      <PickSheet
        open={adding}
        title={t('Add a product')}
        items={others}
        onPick={(p) => {
          setRows((all) => [...all, { id: p.id, name: p.name, ordered: null, n: 1 }]);
          setAdding(false);
        }}
        onClose={() => setAdding(false)}
      />
      <ErrorNote error={act.error} />
      {rows.length ? (
        <>
          <Btn
            label={t('Delivery completed')}
            busy={busy === 'done'}
            disabled={busy !== null}
            onPress={() => void save(true)}
            testID="delivery-complete"
          />
          <Btn
            kind="ghost"
            label={t('Save draft')}
            busy={busy === 'draft'}
            disabled={busy !== null}
            onPress={() => void save(false)}
            testID="delivery-draft"
          />
        </>
      ) : null}
    </Card>
  );
}

/** What an admin sets once for a store: about when it is delivered, and whether it approves. */
function StoreDelivery({ id, name }: { id: string; name: string }) {
  const all = useLoad<{ items: DeliveryContractor[] }>('/contractors');
  const c = all.data?.items.find((x) => x.contractor.id === id);
  if (!c) return null;
  return (
    <StoreForm
      key={JSON.stringify(c.approxTime)}
      c={c}
      name={name}
      onDone={() => void all.reload()}
    />
  );
}

function StoreForm({
  c,
  name,
  onDone,
}: {
  c: DeliveryContractor;
  name: string;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(c.approxTime?.start ?? '');
  const [end, setEnd] = useState(c.approxTime?.end ?? '');
  const act = useAction();
  const put = (path: string, body: unknown) =>
    act.run(async () => {
      await api.put(`/contractors/${c.contractor.id}/${path}`, body);
      good();
      setOpen(false);
      onDone();
    });
  return (
    <Card testID="store-delivery">
      <Row between>
        <View style={{ flex: 1 }}>
          <Txt w={600}>{t('Approximate delivery time for {name}', { name })}</Txt>
          <Muted>
            {c.approxTime ? `${c.approxTime.start}–${c.approxTime.end}` : t('No time set')}
          </Muted>
        </View>
        {open ? null : <LinkBtn label={t('Change')} onPress={() => setOpen(true)} />}
      </Row>
      {open ? (
        <>
          <Row gap={10} style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <TimeField label={t('From')} value={start} onChange={setStart} />
            </View>
            <View style={{ flex: 1 }}>
              <TimeField label={t('To')} value={end} onChange={setEnd} />
            </View>
          </Row>
          <Btn
            label={t('Save time')}
            busy={act.busy}
            disabled={!start || !end}
            onPress={() => void put('approx-time', { start, end })}
            testID="delivery-time-save"
          />
        </>
      ) : null}
      <Row
        between
        style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, minHeight: 52 }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Txt w={600}>{t('{name} approves each delivery', { name })}</Txt>
          <Muted>
            {c.storeApproval
              ? t('A completed delivery waits until the store approves it.')
              : t('Off: a delivery is confirmed as soon as you complete it.')}
          </Muted>
        </View>
        <Switch
          testID="store-approval"
          accessibilityLabel={t('{name} approves each delivery', { name })}
          value={c.storeApproval}
          disabled={act.busy}
          onValueChange={(on) => void put('store-approval', { on })}
          trackColor={{ true: C.main }}
        />
      </Row>
      <ErrorNote error={act.error} />
    </Card>
  );
}
